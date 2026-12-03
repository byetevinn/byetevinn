import { z } from 'zod';
import { normalizePr, normalizeReview, type NormalizedEvent } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, type GithubRuntimeContext } from './common.js';

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        databaseId createdAt updatedAt mergedAt closedAt
        author { login } mergedBy { login }
        reviews(first: 100) { totalCount nodes { databaseId submittedAt author { login } } }
      }
    }
  }
}`;

const Actor = z.object({ login: z.string() }).nullable();
const Schema = z.object({
  repository: z
    .object({
      pullRequests: z.object({
        pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
        nodes: z.array(
          z.object({
            databaseId: z.number(),
            createdAt: z.iso.datetime(),
            updatedAt: z.iso.datetime(),
            mergedAt: z.iso.datetime().nullable(),
            closedAt: z.iso.datetime().nullable(),
            author: Actor,
            mergedBy: Actor,
            reviews: z.object({
              totalCount: z.number(),
              nodes: z.array(
                z.object({
                  databaseId: z.number(),
                  submittedAt: z.iso.datetime().nullable(),
                  author: Actor,
                }),
              ),
            }),
          }),
        ),
      }),
    })
    .nullable(),
});

type Page = {
  prs: NormalizedEvent[];
  reviews: NormalizedEvent[];
  gaps: Gap[];
  cursor: string | null;
};

/**
 * PRs (created, merged by author, merged by me, closed unmerged) and reviews come from the same
 * query, so the two collectors share one fetch per (source, window, page). Pages are ordered by
 * update time and stop once older than the window (late updates are caught by the overlap and by
 * reconciliation). Reviews truncated at 100 per PR are reported as gaps.
 */
export function prCollectors(
  client: GithubClient,
  ctx: GithubRuntimeContext,
): [Collector, Collector] {
  const memo = new Map<string, Promise<Page>>();
  const fetchPage = (req: CollectRequest): Promise<Page> => {
    const key = `${req.sourceId}|${req.window.from}|${req.window.to}|${req.cursor ?? ''}`;
    const hit = memo.get(key);
    if (hit) return hit;
    const p = (async (): Promise<Page> => {
      const name = splitName(ctx.nameOf(req.sourceId));
      const empty = { prs: [], reviews: [], cursor: null };
      if (!name)
        return {
          ...empty,
          gaps: [{ from: req.window.from, to: req.window.to, reason: 'source-unresolved' }],
        };
      const data = await client.graphql(
        QUERY,
        { owner: name[0], name: name[1], after: req.cursor },
        Schema,
        { signal: req.signal },
      );
      req.budget.spend(1);
      if (data.repository === null)
        return {
          ...empty,
          gaps: [{ from: req.window.from, to: req.window.to, reason: 'source-inaccessible' }],
        };
      const { nodes, pageInfo } = data.repository.pullRequests;
      const prs: NormalizedEvent[] = [];
      const reviews: NormalizedEvent[] = [];
      const gaps: Gap[] = [];
      let reachedOlder = false;
      for (const n of nodes) {
        if (n.updatedAt < req.window.from) {
          reachedOlder = true;
          break;
        }
        prs.push(...normalizePr(n, req.sourceId, ctx.who));
        for (const r of n.reviews.nodes)
          reviews.push(
            ...normalizeReview({ ...r, pullRequestAuthor: n.author }, req.sourceId, ctx.who),
          );
        if (n.reviews.totalCount > n.reviews.nodes.length)
          gaps.push({ from: n.updatedAt, to: n.updatedAt, reason: 'reviews-truncated' });
      }
      const more = !reachedOlder && pageInfo.hasNextPage && pageInfo.endCursor !== null;
      return { prs, reviews, gaps, cursor: more ? pageInfo.endCursor : null };
    })();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    return p;
  };
  const make = (name: string, kind: 'prs' | 'reviews'): Collector => ({
    name,
    kind,
    kinds:
      kind === 'prs'
        ? ['pr.created', 'pr.merged.authored', 'pr.merged.by-me', 'pr.closed-unmerged.authored']
        : ['review.submitted'],
    async collect(req) {
      const page = await fetchPage(req);
      // Truncation gaps are attributed to reviews only; PR coverage is unaffected by them.
      const gaps =
        kind === 'reviews' ? page.gaps : page.gaps.filter((g) => g.reason !== 'reviews-truncated');
      return {
        events: kind === 'prs' ? page.prs : page.reviews,
        remove: [],
        cursor: page.cursor,
        gaps,
      } satisfies CollectResult;
    },
  });
  return [make('github-prs', 'prs'), make('github-reviews', 'reviews')];
}
