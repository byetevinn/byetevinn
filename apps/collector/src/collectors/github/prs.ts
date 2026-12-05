import { z } from 'zod';
import { normalizePr, normalizeReview, type NormalizedEvent } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, stableNumber, type GithubRuntimeContext } from './common.js';
import { PR_REVIEWS_MORE, restOfConnection } from './pagination.js';

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: 50, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id databaseId createdAt updatedAt mergedAt closedAt
        author { login } mergedBy { login }
        reviews(first: 100) { totalCount pageInfo { hasNextPage endCursor } nodes { databaseId submittedAt state author { login } } }
        timelineItems(first: 100, itemTypes: [REOPENED_EVENT]) { pageInfo { hasNextPage endCursor } nodes { ... on ReopenedEvent { id createdAt actor { login } } } }
      }
    }
  }
}`;

export const PageInfoSchema = z.object({
  hasNextPage: z.boolean(),
  endCursor: z.string().nullable(),
});
export const ActorSchema = z.object({ login: z.string() }).nullable();
export const ReviewNodeSchema = z.object({
  databaseId: z.number(),
  submittedAt: z.iso.datetime().nullable(),
  state: z.string().optional(),
  author: ActorSchema,
});
export const PrConnectionSchema = z.object({
  pageInfo: PageInfoSchema,
  nodes: z.array(
    z.object({
      id: z.string().optional(),
      databaseId: z.number(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
      mergedAt: z.iso.datetime().nullable(),
      closedAt: z.iso.datetime().nullable(),
      author: ActorSchema,
      mergedBy: ActorSchema,
      reviews: z.object({
        totalCount: z.number(),
        pageInfo: PageInfoSchema.default({ hasNextPage: false, endCursor: null }),
        nodes: z.array(ReviewNodeSchema),
      }),
      timelineItems: z
        .object({
          totalCount: z.number().optional(),
          pageInfo: PageInfoSchema.default({ hasNextPage: false, endCursor: null }),
          nodes: z.array(
            z.object({ id: z.string(), createdAt: z.iso.datetime(), actor: ActorSchema }),
          ),
        })
        .default({ pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }),
    }),
  ),
});
const Schema = z.object({
  repository: z.object({ pullRequests: PrConnectionSchema }).nullable(),
});

type Page = {
  prs: NormalizedEvent[];
  reviews: NormalizedEvent[];
  gaps: Gap[];
  cursor: string | null;
};

export interface PrCollectorOptions {
  batch?: {
    getPrs(
      sourceId: string,
      signal?: AbortSignal,
    ): Promise<{ pullRequests: z.infer<typeof PrConnectionSchema> } | null | undefined>;
  };
}

/**
 * PRs (created, merged by author, merged by me, closed unmerged) and reviews come from the same
 * query, so the two collectors share one fetch per (source, window, page). Pages are ordered by
 * update time and stop once older than the window (late updates are caught by the overlap and by
 * reconciliation). Reviews truncated at 100 per PR are reported as gaps.
 */
export function prCollectors(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  opts: PrCollectorOptions = {},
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
      const pre =
        req.cursor === null && opts.batch
          ? await opts.batch.getPrs(req.sourceId, req.signal)
          : undefined;
      const data =
        pre !== undefined
          ? { repository: pre }
          : await client.graphql(
              QUERY,
              { owner: name[0], name: name[1], after: req.cursor },
              Schema,
              { signal: req.signal },
            );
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
        const reopened = n.timelineItems.nodes.map((t) => ({
          id: stableNumber(t.id),
          createdAt: t.createdAt,
          actor: t.actor,
        }));
        if (n.timelineItems.pageInfo.hasNextPage)
          gaps.push({ from: n.updatedAt, to: n.updatedAt, reason: 'prs-truncated' });
        prs.push(...normalizePr({ ...n, reopened }, req.sourceId, ctx.who));
        let revs = n.reviews.nodes;
        if (n.reviews.pageInfo.hasNextPage) {
          const rest = await restOfConnection(
            client,
            PR_REVIEWS_MORE,
            n.id ?? String(n.databaseId),
            n.reviews.pageInfo,
            ReviewNodeSchema,
            'reviews',
            req.signal,
          );
          revs = [...revs, ...rest.nodes];
        }
        // Whatever the pagination managed, a count that does not add up is an explicit gap.
        if (n.reviews.totalCount > revs.length)
          gaps.push({ from: n.updatedAt, to: n.updatedAt, reason: 'reviews-truncated' });
        for (const r of revs)
          reviews.push(
            ...normalizeReview({ ...r, pullRequestAuthor: n.author }, req.sourceId, ctx.who),
          );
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
