import { z } from 'zod';
import { normalizeCommit, type NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, type GithubRuntimeContext } from './common.js';
import { CODE_FILTER_VERSION, codeStats, type FileStat } from './filters.js';
import type { GitFallback } from './git-fallback.js';

const PER_PAGE = 100;
/** The commit detail lists at most 3000 files (30 pages of 100). */
const MAX_FILE_PAGES = 30;

const Count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const Item = z.object({
  sha: z.string(),
  parents: z.array(z.object({ sha: z.string() })),
  commit: z.object({
    message: z.string(),
    author: z.object({ email: z.string().nullable(), date: z.iso.datetime() }),
  }),
  author: z.object({ login: z.string() }).nullable(),
  committer: z.object({ login: z.string() }).nullable(),
});
const Detail = z.object({
  parents: z.array(z.object({ sha: z.string() })).optional(),
  stats: z.object({ additions: Count, deletions: Count }),
  // No default: a missing list is "unavailable", never "no files".
  files: z.array(z.object({ filename: z.string(), additions: Count, deletions: Count })),
});

export interface CommitOptions {
  /** Local Git fallback for authorized sources (diffs the API cannot list completely). */
  gitFallback?: GitFallback;
  /** Additional authorized branches to read besides the default one (deduplicated by SHA). */
  branches?: readonly string[];
}

export type DetailResult =
  | { kind: 'ok'; files: FileStat[] }
  | { kind: 'merge' }
  | { kind: 'truncated'; totals: { additions: number; deletions: number } | null }
  | { kind: 'unavailable' };

/**
 * Reads every page of a commit's file list and checks it against the reported totals for BOTH
 * additions and deletions, independently of how many files or lines there are. A mismatch (or the
 * 3000-file ceiling) means the list is not trustworthy, never that the rest is zero.
 */
export async function fetchCommitFiles(
  client: GithubClient,
  owner: string,
  repo: string,
  sha: string,
  signal?: AbortSignal,
): Promise<DetailResult> {
  const files: FileStat[] = [];
  let totals: { additions: number; deletions: number } | null = null;
  for (let page = 1; page <= MAX_FILE_PAGES; page++) {
    let data: z.infer<typeof Detail>;
    try {
      data = (
        await client.rest(
          `/repos/${owner}/${repo}/commits/${sha}`,
          { per_page: PER_PAGE, page },
          Detail,
          { signal },
        )
      ).data;
    } catch (e) {
      if (e instanceof GithubError && (e.kind === 'invalid-response' || e.kind === 'not-found'))
        return { kind: 'unavailable' };
      throw e;
    }
    totals = data.stats;
    if (data.parents && data.parents.length > 1) return { kind: 'merge' };
    files.push(...data.files);
    if (data.files.length < PER_PAGE) break;
  }
  const add = files.reduce((a, f) => a + f.additions, 0);
  const del = files.reduce((a, f) => a + f.deletions, 0);
  if (totals && add === totals.additions && del === totals.deletions) return { kind: 'ok', files };
  return { kind: 'truncated', totals };
}

function parseCommitCursor(raw: string | null): { bi: number; pg: number; offset: number } {
  if (raw === null) return { bi: 0, pg: 1, offset: 0 };
  const invalid = () =>
    Object.assign(new Error('Invalid commit cursor'), { kind: 'invalid-cursor' });
  const parts = raw.split(':');
  if (parts.length < 2 || parts.length > 3) throw invalid();
  const bi = Number(parts[0]);
  const pg = Number(parts[1]);
  const offset = parts.length === 3 ? Number(parts[2]) : 0;
  if (
    !Number.isInteger(bi) ||
    bi < 0 ||
    !Number.isInteger(pg) ||
    pg < 1 ||
    !Number.isInteger(offset) ||
    offset < 0
  )
    throw invalid();
  return { bi, pg, offset };
}

/**
 * Commits authored by the target (author, authorized aliases, co-author trailers) on the default
 * branch and on explicitly authorized extra branches. There is deliberately NO remote author filter:
 * the API matches only the primary author, so filtering remotely would hide commits where the target
 * is a co-author (trailer) or uses an authorized e-mail alias. Attribution is decided locally
 * (`normalizeCommit`); the scan stays bounded by the shared request budget and the sync window, and
 * a budget pause is reported as a gap, never as complete coverage. Merge commits (more than one parent) are not counted
 * and carry no diff, so merges and squashes never double count. Statistics come from the paginated,
 * total-checked commit detail; when it cannot be trusted the authorized local Git fallback is used
 * (and compared with the API totals); otherwise the commit has no statistics and a gap is reported.
 * Statistics already stored under the same filter version and methodology are reused (no request).
 */
export function commitsCollector(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  opts: CommitOptions = {},
): Collector {
  const branches: Array<string | null> = [null, ...(opts.branches ?? [])];
  return {
    name: 'github-commits',
    kind: 'commits',
    kinds: ['commit.authored'],
    async collect(req: CollectRequest): Promise<CollectResult> {
      const name = splitName(ctx.nameOf(req.sourceId));
      const gap = (reason: string): Gap => ({ from: req.window.from, to: req.window.to, reason });
      if (!name) return { events: [], remove: [], cursor: null, gaps: [gap('source-unresolved')] };
      // Cursor: `<branchIndex>:<page>` or `<branchIndex>:<page>:<itemOffset>`.
      const { bi, pg, offset } = parseCommitCursor(req.cursor);
      const branch = branches[bi] ?? null;
      const nextBranch = bi + 1 < branches.length ? `${bi + 1}:1` : null;
      let res;
      try {
        res = await client.rest(
          `/repos/${name[0]}/${name[1]}/commits`,
          {
            since: req.window.from,
            until: req.window.to,
            per_page: PER_PAGE,
            page: pg,
            ...(branch && { sha: branch }),
          },
          z.array(Item),
          { signal: req.signal },
        );
      } catch (e) {
        // GitHub returns 409 ("Git Repository is empty.") for uninitialized repos with 0 commits.
        if (e instanceof GithubError && e.status === 409)
          return { events: [], remove: [], cursor: nextBranch, gaps: [] };
        throw e;
      }
      const gaps: Gap[] = [];
      const mine: Array<{ e: NormalizedEvent; sha: string }> = [];
      for (const c of res.data) {
        if (c.parents.length > 1) continue;
        const [e] = normalizeCommit(
          {
            sha: c.sha,
            message: c.commit.message,
            authoredAt: c.commit.author.date,
            authorLogin: c.author?.login ?? null,
            authorEmail: c.commit.author.email,
            committerLogin: c.committer?.login ?? null,
          },
          req.sourceId,
          ctx.who,
        );
        if (e) mine.push({ e, sha: c.sha });
      }
      const nextPage = res.data.length < PER_PAGE ? null : `${bi}:${pg + 1}`;
      const pageAfter = nextPage ?? nextBranch;
      if (offset >= mine.length) return { events: [], remove: [], cursor: pageAfter, gaps };
      const slice = mine.slice(offset);
      const stored =
        (await req.known?.(slice.map((m) => m.e))) ?? new Map<string, NormalizedEvent>();
      const events: NormalizedEvent[] = [];
      for (let idx = offset; idx < mine.length; idx++) {
        const { e, sha } = mine[idx]!;
        const hit = stored.get(e.id);
        const reusable =
          hit?.code !== undefined &&
          hit.sourceId === e.sourceId &&
          hit.code.filterVersion === CODE_FILTER_VERSION &&
          hit.code.methodologyVersion === ctx.methodologyVersion;
        if (reusable && hit) {
          events.push({ ...e, code: hit.code });
          continue;
        }
        const out = await statsFor(
          client,
          opts.gitFallback,
          name,
          req,
          sha,
          ctx.methodologyVersion,
        );
        if (out.stop) {
          const budgetGap: Gap = {
            from: e.occurredAt,
            to: e.occurredAt,
            reason: 'code-stats-budget',
          };
          // If the very first item on this resume exceeded remaining budget, persist it without stats
          // and advance past it so the runner never gets stuck in a zero-progress loop.
          if (idx === offset) {
            events.push(e);
            const nextCursor = idx + 1 < mine.length ? `${bi}:${pg}:${idx + 1}` : pageAfter;
            return {
              events,
              remove: [],
              cursor: nextCursor,
              gaps: [...gaps, budgetGap],
              pausedByBudget: true,
            };
          }
          return {
            events,
            remove: [],
            cursor: `${bi}:${pg}:${idx}`,
            gaps: [...gaps, budgetGap],
            pausedByBudget: true,
          };
        }
        if (out.code) events.push({ ...e, code: out.code });
        else events.push(e);
        if (out.gap) gaps.push({ from: e.occurredAt, to: e.occurredAt, reason: out.gap });
      }
      return { events, remove: [], cursor: pageAfter, gaps };
    },
  };
}

async function statsFor(
  client: GithubClient,
  fallback: GitFallback | undefined,
  name: [string, string],
  req: CollectRequest,
  sha: string,
  methodologyVersion: string,
): Promise<{ code?: NormalizedEvent['code']; gap?: string; stop?: boolean }> {
  let api: DetailResult;
  try {
    api = await fetchCommitFiles(client, name[0], name[1], sha, req.signal);
  } catch (e) {
    if (e instanceof GithubError && e.kind === 'budget-exhausted') return { stop: true };
    throw e;
  }
  const withMeta = (files: FileStat[]) => ({ ...codeStats(files), methodologyVersion });
  if (api.kind === 'merge') return {};
  if (api.kind === 'ok') return { code: withMeta(api.files) };
  const git = await fallback?.stats(req.sourceId, sha);
  if (!git) return { gap: api.kind === 'truncated' ? 'diff-truncated' : 'diff-unavailable' };
  const add = git.reduce((a, f) => a + f.additions, 0);
  const del = git.reduce((a, f) => a + f.deletions, 0);
  // When the API reported totals, a different Git result is a disagreement: trust neither.
  if (
    api.kind === 'truncated' &&
    api.totals &&
    (api.totals.additions !== add || api.totals.deletions !== del)
  )
    return { gap: 'diff-mismatch' };
  return { code: withMeta(git) };
}

export { CODE_FILTER_VERSION };
