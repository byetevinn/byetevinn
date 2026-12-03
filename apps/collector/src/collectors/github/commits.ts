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

type DetailResult =
  | { kind: 'ok'; files: FileStat[] }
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
    files.push(...data.files);
    if (data.files.length < PER_PAGE) break;
  }
  const add = files.reduce((a, f) => a + f.additions, 0);
  const del = files.reduce((a, f) => a + f.deletions, 0);
  if (totals && add === totals.additions && del === totals.deletions) return { kind: 'ok', files };
  return { kind: 'truncated', totals };
}

/**
 * Commits authored by the target (author, authorized aliases, co-author trailers) on the default
 * branch and on explicitly authorized extra branches. The remote author filter is only used when no
 * alias exists, so co-authorship is never lost. Merge commits (more than one parent) are not counted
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
      // Cursor: `<branchIndex>:<page>`.
      const [bi, pg] = (req.cursor ?? '0:1').split(':').map(Number) as [number, number];
      const branch = branches[bi] ?? null;
      const res = await client.rest(
        `/repos/${name[0]}/${name[1]}/commits`,
        {
          since: req.window.from,
          until: req.window.to,
          per_page: PER_PAGE,
          page: pg,
          ...(branch && { sha: branch }),
          ...(ctx.who.emails.length === 0 && { author: ctx.who.login }),
        },
        z.array(Item),
        { signal: req.signal },
      );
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
      const stored =
        (await req.known?.(mine.map((m) => m.e))) ?? new Map<string, NormalizedEvent>();
      const events: NormalizedEvent[] = [];
      for (const { e, sha } of mine) {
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
        if (out.code) events.push({ ...e, code: out.code });
        else events.push(e);
        if (out.gap) gaps.push({ from: e.occurredAt, to: e.occurredAt, reason: out.gap });
        if (out.stop)
          return {
            events,
            remove: [],
            cursor: req.cursor ?? '0:1',
            gaps: [...gaps, gap('code-stats-budget')],
          };
      }
      const nextPage = res.data.length < PER_PAGE ? null : `${bi}:${pg + 1}`;
      const nextBranch = bi + 1 < branches.length ? `${bi + 1}:1` : null;
      return { events, remove: [], cursor: nextPage ?? nextBranch, gaps };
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
