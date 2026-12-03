import { z } from 'zod';
import { normalizeCommit } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, type GithubRuntimeContext } from './common.js';
import { CODE_FILTER_VERSION, codeStats, type FileStat } from './filters.js';

const PER_PAGE = 100;
const MAX_FILES = 300; // GitHub lists at most 300 files of a commit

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
  stats: z.object({ additions: z.number(), deletions: z.number() }),
  files: z
    .array(z.object({ filename: z.string(), additions: z.number(), deletions: z.number() }))
    .default([]),
});

export interface CommitOptions {
  /** True when the commit already has statistics for the current filter version (avoids re-fetching). */
  hasCode?(sha: string): boolean;
}

/**
 * Commits of the default branch authored by the target (author, authorized aliases, co-author
 * trailers). Merge commits (more than one parent) are not counted and carry no diff, so merges and
 * squashes never double count. Diff statistics come from the commit detail; truncated file lists
 * are never presented as complete (a gap is reported and the commit has no statistics).
 */
export function commitsCollector(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  opts: CommitOptions = {},
): Collector {
  return {
    name: 'github-commits',
    kind: 'commits',
    kinds: ['commit.authored'],
    async collect(req: CollectRequest): Promise<CollectResult> {
      const name = splitName(ctx.nameOf(req.sourceId));
      if (!name)
        return {
          events: [],
          remove: [],
          cursor: null,
          gaps: [{ from: req.window.from, to: req.window.to, reason: 'source-unresolved' }],
        };
      const page = req.cursor === null ? 1 : Number(req.cursor);
      const res = await client.rest(
        `/repos/${name[0]}/${name[1]}/commits`,
        {
          since: req.window.from,
          until: req.window.to,
          per_page: PER_PAGE,
          page,
          ...(ctx.who.emails.length === 0 && { author: ctx.who.login }),
        },
        z.array(Item),
        { signal: req.signal },
      );
      req.budget.spend(1);
      const gaps: Gap[] = [];
      const events = [];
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
        if (!e) continue;
        if (opts.hasCode?.(c.sha)) {
          events.push(e);
          continue;
        }
        if (req.budget.remaining() <= 0) {
          gaps.push({ from: e.occurredAt, to: e.occurredAt, reason: 'code-stats-budget' });
          events.push(e);
          continue;
        }
        const detail = await client.rest(
          `/repos/${name[0]}/${name[1]}/commits/${c.sha}`,
          undefined,
          Detail,
          { signal: req.signal },
        );
        req.budget.spend(1);
        const files: FileStat[] = detail.data.files;
        const sumAdd = files.reduce((a, f) => a + f.additions, 0);
        const truncated = files.length >= MAX_FILES && sumAdd !== detail.data.stats.additions;
        if (truncated) {
          gaps.push({ from: e.occurredAt, to: e.occurredAt, reason: 'diff-truncated' });
          events.push(e);
        } else events.push({ ...e, code: codeStats(files) });
      }
      return {
        events,
        remove: [],
        cursor: res.data.length < PER_PAGE ? null : String(page + 1),
        gaps,
      };
    },
  };
}

export { CODE_FILTER_VERSION };
