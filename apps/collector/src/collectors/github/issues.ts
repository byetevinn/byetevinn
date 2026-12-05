import { z } from 'zod';
import { normalizeIssue } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, stableNumber, type GithubRuntimeContext } from './common.js';
import { ISSUE_TIMELINE_MORE, restOfConnection } from './pagination.js';

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 50, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id databaseId createdAt updatedAt author { login }
        timelineItems(first: 100, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { __typename ... on ClosedEvent { id createdAt actor { login } } ... on ReopenedEvent { id createdAt actor { login } } }
        }
      }
    }
  }
}`;

const Actor = z.object({ login: z.string() }).nullable();
const Item = z.object({
  __typename: z.enum(['ClosedEvent', 'ReopenedEvent']),
  id: z.string(),
  createdAt: z.iso.datetime(),
  actor: Actor,
});
export const IssueConnectionSchema = z.object({
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
  nodes: z.array(
    z.object({
      id: z.string().optional(),
      databaseId: z.number(),
      createdAt: z.iso.datetime(),
      updatedAt: z.iso.datetime(),
      author: Actor,
      timelineItems: z.object({
        totalCount: z.number(),
        pageInfo: z
          .object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() })
          .default({ hasNextPage: false, endCursor: null }),
        nodes: z.array(Item),
      }),
    }),
  ),
});
const Schema = z.object({
  repository: z.object({ issues: IssueConnectionSchema }).nullable(),
});

export interface IssueCollectorOptions {
  batch?: {
    getIssues(
      sourceId: string,
      signal?: AbortSignal,
    ): Promise<{ issues: z.infer<typeof IssueConnectionSchema> } | null | undefined>;
  };
}

/**
 * Issues (never PRs) with the closing/reopening actor taken from the timeline, so authorship and
 * action stay separate (an issue closed by someone else is not "closed by me"; `closedAt` is not
 * used). The metric counts closing events (an issue closed and reopened twice yields two). A
 * timeline longer than 100 items is reported as a gap.
 */
export function issuesCollector(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  opts: IssueCollectorOptions = {},
): Collector {
  return {
    name: 'github-issues',
    kind: 'issues',
    kinds: ['issue.created', 'issue.closed.authored', 'issue.closed.by-me', 'issue.reopened.by-me'],
    async collect(req: CollectRequest): Promise<CollectResult> {
      const name = splitName(ctx.nameOf(req.sourceId));
      if (!name)
        return {
          events: [],
          remove: [],
          cursor: null,
          gaps: [{ from: req.window.from, to: req.window.to, reason: 'source-unresolved' }],
        };
      const pre =
        req.cursor === null && opts.batch
          ? await opts.batch.getIssues(req.sourceId, req.signal)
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
          events: [],
          remove: [],
          cursor: null,
          gaps: [{ from: req.window.from, to: req.window.to, reason: 'source-inaccessible' }],
        };
      const { nodes, pageInfo } = data.repository.issues;
      const events = [];
      const gaps: Gap[] = [];
      let reachedOlder = false;
      for (const n of nodes) {
        if (n.updatedAt < req.window.from) {
          reachedOlder = true;
          break;
        }
        let items = n.timelineItems.nodes;
        if (n.timelineItems.pageInfo.hasNextPage) {
          const rest = await restOfConnection(
            client,
            ISSUE_TIMELINE_MORE,
            n.id ?? String(n.databaseId),
            n.timelineItems.pageInfo,
            Item,
            'timelineItems',
            req.signal,
          );
          items = [...items, ...rest.nodes];
        }
        if (n.timelineItems.totalCount > items.length)
          gaps.push({ from: n.updatedAt, to: n.updatedAt, reason: 'timeline-truncated' });
        events.push(
          ...normalizeIssue(
            {
              databaseId: n.databaseId,
              createdAt: n.createdAt,
              updatedAt: n.updatedAt,
              author: n.author,
              timeline: items.map((t) => ({
                type: t.__typename === 'ClosedEvent' ? ('closed' as const) : ('reopened' as const),
                createdAt: t.createdAt,
                actor: t.actor,
                id: stableNumber(t.id),
              })),
            },
            req.sourceId,
            ctx.who,
          ),
        );
      }
      const more = !reachedOlder && pageInfo.hasNextPage && pageInfo.endCursor !== null;
      return { events, remove: [], cursor: more ? pageInfo.endCursor : null, gaps };
    },
  };
}
