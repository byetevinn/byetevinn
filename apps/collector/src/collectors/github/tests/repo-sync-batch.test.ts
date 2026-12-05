import { describe, expect, it } from 'vitest';
import {
  createGithubClient,
  type Transport,
  type TransportRequest,
} from '@byetevinn/github-client';
import { createBudget } from '../../types.js';
import { stepSearchWindow } from '../account-search.js';
import { issuesCollector } from '../issues.js';
import { prCollectors } from '../prs.js';
import { createRepoSyncBatch } from '../repo-sync-batch.js';

const WHO = { login: 'me', emails: ['me@example.com'], excludedLogins: [] };

describe('repo-sync-batch and adaptive search pacing', () => {
  it('batches PRs and Issues across repos in 1 GraphQL call and falls back on batch error', async () => {
    const gqlCalls: Array<{ query: string; variables: Record<string, unknown> }> = [];
    let failBatch = false;
    const transport: Transport = async (req: TransportRequest) => {
      const body = (req.params ?? {}) as { query?: string; variables?: Record<string, unknown> };
      const query = String(body.query ?? '');
      const variables = body.variables ?? {};
      gqlCalls.push({ query, variables });

      if (query.includes('r0: repository')) {
        if (failBatch) {
          return { status: 200, headers: {}, data: { errors: [{ message: 'partial' }] } };
        }
        return {
          status: 200,
          headers: {},
          data: {
            data: {
              r0: {
                pullRequests: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      id: 'PR_1',
                      databaseId: 10,
                      createdAt: '2026-03-19T10:00:00Z',
                      updatedAt: '2026-03-19T10:00:00Z',
                      mergedAt: null,
                      closedAt: null,
                      author: { login: 'me' },
                      mergedBy: null,
                      reviews: {
                        totalCount: 0,
                        pageInfo: { hasNextPage: false, endCursor: null },
                        nodes: [],
                      },
                      timelineItems: {
                        pageInfo: { hasNextPage: false, endCursor: null },
                        nodes: [],
                      },
                    },
                  ],
                },
                issues: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [],
                },
              },
              r1: {
                pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
                issues: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      id: 'I_1',
                      databaseId: 20,
                      createdAt: '2026-03-19T11:00:00Z',
                      updatedAt: '2026-03-19T11:00:00Z',
                      author: { login: 'me' },
                      timelineItems: {
                        totalCount: 0,
                        pageInfo: { hasNextPage: false, endCursor: null },
                        nodes: [],
                      },
                    },
                  ],
                },
              },
            },
          },
        };
      }
      return {
        status: 200,
        headers: {},
        data: {
          data: {
            repository: {
              pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
              issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
            },
          },
        },
      };
    };

    const client = createGithubClient({ transport, env: { sleep: async () => {} } });
    const ctx = {
      who: WHO,
      methodologyVersion: 'm1',
      nameOf: (id: string) => (id === 'repo:1' ? 'me/a' : id === 'repo:2' ? 'me/b' : undefined),
    };
    const batch = createRepoSyncBatch(client, ctx, ['repo:1', 'repo:2']);
    const [prs, reviews] = prCollectors(client, ctx, { batch });
    const issues = issuesCollector(client, ctx, { batch });

    const reqBase = {
      window: { from: '2026-03-19T00:00:00Z', to: '2026-03-20T00:00:00Z' },
      cursor: null,
      budget: createBudget(50),
    };
    const [p1, r1, i1, p2, i2] = await Promise.all([
      prs.collect({ ...reqBase, sourceId: 'repo:1' }),
      reviews.collect({ ...reqBase, sourceId: 'repo:1' }),
      issues.collect({ ...reqBase, sourceId: 'repo:1' }),
      prs.collect({ ...reqBase, sourceId: 'repo:2' }),
      issues.collect({ ...reqBase, sourceId: 'repo:2' }),
    ]);

    expect(gqlCalls).toHaveLength(1);
    expect(p1.events).toHaveLength(1);
    expect(r1.events).toHaveLength(0);
    expect(i1.events).toHaveLength(0);
    expect(p2.events).toHaveLength(0);
    expect(i2.events).toHaveLength(1);

    // Fallback when batch fails
    failBatch = true;
    const batch2 = createRepoSyncBatch(client, ctx, ['repo:1']);
    const [prsFallback] = prCollectors(client, ctx, { batch: batch2 });
    const fb = await prsFallback.collect({ ...reqBase, sourceId: 'repo:1' });
    expect(fb.events).toHaveLength(0);
    expect(gqlCalls.some((c) => !c.query.includes('r0: repository'))).toBe(true);
  });

  it('skips Search API pacing sleep when stack is empty (last slice)', async () => {
    const client = createGithubClient({
      transport: async () => ({
        status: 200,
        headers: { 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '25' },
        data: { total_count: 0, incomplete_results: false, items: [] },
      }),
    });
    const t0 = performance.now();
    const res = await stepSearchWindow({
      client,
      url: '/search/issues',
      buildQuery: () => 'author:me',
      stack: [{ kind: 'prs', from: '2026-03-19T00:00:00Z', to: '2026-03-20T00:00:00Z', page: 1 }],
      schema: (await import('../account-search.js')).IssueSearchSchema,
      budget: createBudget(10),
      onItems: () => ({ events: [], gaps: [] }),
    });
    expect(res.cursor).toBeNull();
    expect(performance.now() - t0).toBeLessThan(1000);
  });
});
