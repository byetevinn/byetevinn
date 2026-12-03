import { z } from 'zod';
import { GithubError, type GithubClient } from '@byetevinn/github-client';

const MAX_PAGES = 30;

/**
 * Reads the remaining pages of a GraphQL connection of one node (reviews of a PR, timeline of an
 * issue) after the first page was embedded in the parent query. Returns what was read and whether
 * the whole connection was covered; budget exhaustion or a page limit is an explicit incomplete.
 */
export async function restOfConnection<T>(
  client: GithubClient,
  query: string,
  id: string,
  first: { endCursor: string | null; hasNextPage: boolean },
  node: z.ZodType<T>,
  field: 'reviews' | 'timelineItems',
  signal?: AbortSignal,
): Promise<{ nodes: T[]; complete: boolean }> {
  const Page = z.object({
    node: z
      .record(
        z.string(),
        z.object({
          pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
          nodes: z.array(node),
        }),
      )
      .nullable(),
  });
  const out: T[] = [];
  let cursor = first.endCursor;
  let more = first.hasNextPage;
  for (let i = 0; more && i < MAX_PAGES; i++) {
    if (cursor === null) return { nodes: out, complete: false };
    let page;
    try {
      page = await client.graphql(query, { id, after: cursor }, Page, { signal });
    } catch (e) {
      if (
        e instanceof GithubError &&
        (e.kind === 'budget-exhausted' || e.kind === 'invalid-response')
      )
        return { nodes: out, complete: false };
      throw e;
    }
    const conn = page.node?.[field];
    if (!conn) return { nodes: out, complete: false };
    out.push(...conn.nodes);
    more = conn.pageInfo.hasNextPage;
    cursor = conn.pageInfo.endCursor;
  }
  return { nodes: out, complete: !more };
}

export const PR_REVIEWS_MORE = `query($id: ID!, $after: String) {
  node(id: $id) { ... on PullRequest { reviews(first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { databaseId submittedAt state author { login } }
  } } }
}`;

export const ISSUE_TIMELINE_MORE = `query($id: ID!, $after: String) {
  node(id: $id) { ... on Issue { timelineItems(first: 100, after: $after, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
    pageInfo { hasNextPage endCursor }
    nodes { __typename ... on ClosedEvent { id createdAt actor { login } } ... on ReopenedEvent { id createdAt actor { login } } }
  } } }
}`;
