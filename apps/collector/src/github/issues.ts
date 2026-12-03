import { z } from 'zod';
import { normalizeIssue } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';
import { splitName, stableNumber, type GithubRuntimeContext } from './common.js';

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    issues(first: 50, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        databaseId createdAt updatedAt author { login }
        timelineItems(first: 100, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
          totalCount
          nodes { __typename ... on ClosedEvent { id createdAt actor { login } } ... on ReopenedEvent { id createdAt actor { login } } }
        }
      }
    }
  }
}`;

const Actor = z.object({ login: z.string() }).nullable();
const Schema = z.object({
  repository: z
    .object({
      issues: z.object({
        pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
        nodes: z.array(
          z.object({
            databaseId: z.number(),
            createdAt: z.iso.datetime(),
            updatedAt: z.iso.datetime(),
            author: Actor,
            timelineItems: z.object({
              totalCount: z.number(),
              nodes: z.array(
                z.object({
                  __typename: z.enum(['ClosedEvent', 'ReopenedEvent']),
                  id: z.string(),
                  createdAt: z.iso.datetime(),
                  actor: Actor,
                }),
              ),
            }),
          }),
        ),
      }),
    })
    .nullable(),
});

/**
 * Issues (never PRs) with the closing/reopening actor taken from the timeline, so authorship and
 * action stay separate (an issue closed by someone else is not "closed by me"; `closedAt` is not
 * used). The metric counts closing events (an issue closed and reopened twice yields two). A
 * timeline longer than 100 items is reported as a gap.
 */
export function issuesCollector(client: GithubClient, ctx: GithubRuntimeContext): Collector {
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
      const data = await client.graphql(
        QUERY,
        { owner: name[0], name: name[1], after: req.cursor },
        Schema,
        { signal: req.signal },
      );
      req.budget.spend(1);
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
        events.push(
          ...normalizeIssue(
            {
              databaseId: n.databaseId,
              createdAt: n.createdAt,
              updatedAt: n.updatedAt,
              author: n.author,
              timeline: n.timelineItems.nodes.map((t) => ({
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
        if (n.timelineItems.totalCount > n.timelineItems.nodes.length)
          gaps.push({ from: n.updatedAt, to: n.updatedAt, reason: 'timeline-truncated' });
      }
      const more = !reachedOlder && pageInfo.hasNextPage && pageInfo.endCursor !== null;
      return { events, remove: [], cursor: more ? pageInfo.endCursor : null, gaps };
    },
  };
}
