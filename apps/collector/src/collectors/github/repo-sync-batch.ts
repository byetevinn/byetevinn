import { z } from 'zod';
import type { GithubClient } from '@byetevinn/github-client';
import { splitName, type GithubRuntimeContext } from './common.js';
import { IssueConnectionSchema } from './issues.js';
import { PrConnectionSchema } from './prs.js';

const BATCH_SIZE = 8;
const SYNC_FIRST = 20;

const BatchRepoSchema = z
  .object({
    pullRequests: PrConnectionSchema,
    issues: IssueConnectionSchema,
  })
  .nullable();

type BatchRepo = z.infer<typeof BatchRepoSchema>;

export interface RepoSyncBatch {
  getPrs(
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<{ pullRequests: z.infer<typeof PrConnectionSchema> } | null | undefined>;
  getIssues(
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<{ issues: z.infer<typeof IssueConnectionSchema> } | null | undefined>;
}

/**
 * Batches the first `sync` GraphQL page of PRs + Issues across up to 8 repositories per request.
 * On any batch-level error it returns `undefined` so individual collectors fall back safely.
 */
export function createRepoSyncBatch(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  repoIds: readonly string[],
): RepoSyncBatch {
  const resolved = repoIds
    .map((id) => ({ id, parts: splitName(ctx.nameOf(id)) }))
    .filter((r): r is { id: string; parts: [string, string] } => r.parts !== null);

  const chunks: Array<Array<{ id: string; parts: [string, string] }>> = [];
  for (let i = 0; i < resolved.length; i += BATCH_SIZE) {
    chunks.push(resolved.slice(i, i + BATCH_SIZE));
  }

  const chunkIndexById = new Map<string, number>();
  chunks.forEach((chunk, idx) => {
    for (const item of chunk) chunkIndexById.set(item.id, idx);
  });

  const promises = new Map<number, Promise<Map<string, BatchRepo> | undefined>>();

  const fetchChunk = (
    idx: number,
    signal?: AbortSignal,
  ): Promise<Map<string, BatchRepo> | undefined> => {
    const existing = promises.get(idx);
    if (existing) return existing;
    const chunk = chunks[idx];
    if (!chunk || chunk.length === 0) return Promise.resolve(undefined);

    const varDefs = chunk.map((_, i) => `$o${i}: String!, $n${i}: String!`).join(', ');
    const fields = chunk
      .map(
        (_, i) => `r${i}: repository(owner: $o${i}, name: $n${i}) {
    pullRequests(first: ${SYNC_FIRST}, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id databaseId createdAt updatedAt mergedAt closedAt
        author { login } mergedBy { login }
        reviews(first: 100) { totalCount pageInfo { hasNextPage endCursor } nodes { databaseId submittedAt state author { login } } }
        timelineItems(first: 100, itemTypes: [REOPENED_EVENT]) { pageInfo { hasNextPage endCursor } nodes { ... on ReopenedEvent { id createdAt actor { login } } } }
      }
    }
    issues(first: ${SYNC_FIRST}, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id databaseId createdAt updatedAt author { login }
        timelineItems(first: 100, itemTypes: [CLOSED_EVENT, REOPENED_EVENT]) {
          totalCount pageInfo { hasNextPage endCursor }
          nodes { __typename ... on ClosedEvent { id createdAt actor { login } } ... on ReopenedEvent { id createdAt actor { login } } }
        }
      }
    }
  }`,
      )
      .join('\n');
    const query = `query(${varDefs}) {\n${fields}\n}`;
    const vars: Record<string, string> = {};
    chunk.forEach((item, i) => {
      vars[`o${i}`] = item.parts[0];
      vars[`n${i}`] = item.parts[1];
    });
    const schema = z.object(Object.fromEntries(chunk.map((_, i) => [`r${i}`, BatchRepoSchema])));

    const p = client
      .graphql(query, vars, schema, { signal, estimatedCost: chunk.length })
      .then((data) => {
        const out = new Map<string, BatchRepo>();
        chunk.forEach((item, i) => {
          out.set(item.id, data[`r${i}`] ?? null);
        });
        return out;
      })
      .catch(() => undefined);

    promises.set(idx, p);
    return p;
  };

  const getRepo = async (
    sourceId: string,
    signal?: AbortSignal,
  ): Promise<BatchRepo | undefined> => {
    const idx = chunkIndexById.get(sourceId);
    if (idx === undefined) return undefined;
    const map = await fetchChunk(idx, signal);
    if (!map || !map.has(sourceId)) return undefined;
    return map.get(sourceId) ?? null;
  };

  return {
    async getPrs(sourceId, signal) {
      const repo = await getRepo(sourceId, signal);
      if (repo === undefined) return undefined;
      return repo === null ? null : { pullRequests: repo.pullRequests };
    },
    async getIssues(sourceId, signal) {
      const repo = await getRepo(sourceId, signal);
      if (repo === undefined) return undefined;
      return repo === null ? null : { issues: repo.issues };
    },
  };
}
