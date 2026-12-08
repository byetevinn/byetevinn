import { describe, expect, it } from 'vitest';
import { createBudget, createGithubClient, type Transport } from '@byetevinn/github-client';
import { accountCommitsCollector } from '../account-collectors.js';

const ok = (data: unknown) => ({
  status: 200,
  headers: {},
  data,
});

describe('accountCommitsCollector enrichment limits and filter upgrades', () => {
  it('enforces maxPerRun across multiple collect() calls and upgrades obsolete filterVersion progressively', async () => {
    const detailCalls: string[] = [];
    const transport: Transport = async (req) => {
      if (req.url === '/search/commits') {
        return ok({
          total_count: 2,
          incomplete_results: false,
          items: [
            {
              sha: 'sha-cf1',
              repository: { full_name: 'me/app', private: true },
              commit: { message: 'feat: one', author: { date: '2026-03-01T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
            {
              sha: 'sha-cf1-b',
              repository: { full_name: 'me/app', private: true },
              commit: { message: 'feat: two', author: { date: '2026-03-01T11:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
          ],
        });
      }
      detailCalls.push(req.url);
      return ok({
        stats: { additions: 110, deletions: 2 },
        files: [
          { filename: 'src/index.ts', additions: 10, deletions: 2 },
          { filename: 'drizzle/0003_mig.sql', additions: 100, deletions: 0 },
        ],
      });
    };
    const client = createGithubClient({ transport });
    const collector = accountCommitsCollector(client, {
      login: 'me',
      who: { login: 'me', emails: [], excludedLogins: [] },
      enrichCodeStats: { methodologyVersion: 'v1', maxPerRun: 1, counter: { count: 0 } },
    });
    const known = async () =>
      new Map([
        [
          'commit.authored:global:sha-cf1',
          {
            id: 'commit.authored:global:sha-cf1',
            kind: 'commit.authored' as const,
            occurredAt: '2026-03-01T10:00:00Z',
            updatedAt: '2026-03-01T10:00:00Z',
            sourceId: 'account:me',
            sourceClass: 'own-personal' as const,
            sourceRef: 'own:me',
            code: {
              rawAdded: 110,
              rawRemoved: 2,
              adjAdded: 110,
              adjRemoved: 2,
              filterVersion: 'cf1',
              languages: { TypeScript: 12 },
              unclassifiedLines: 0,
            },
          },
        ],
      ]);
    const r1 = await collector.collect({
      sourceId: 'account:me',
      window: { from: '2026-03-01T00:00:00Z', to: '2026-03-02T00:00:00Z' },
      cursor: null,
      budget: createBudget({ rest: 50, graphql: 50 }),
      known,
    });
    const r2 = await collector.collect({
      sourceId: 'account:me',
      window: { from: '2026-03-01T00:00:00Z', to: '2026-03-02T00:00:00Z' },
      cursor: null,
      budget: createBudget({ rest: 50, graphql: 50 }),
      known,
    });
    expect(detailCalls).toEqual(['/repos/me/app/commits/sha-cf1']);
    const upgraded = r1.events.find((e) => e.id.endsWith('sha-cf1'));
    expect(upgraded?.code).toMatchObject({
      rawAdded: 110,
      adjAdded: 10,
      filterVersion: 'cf2',
    });
    expect(r2.events.find((e) => e.id.endsWith('sha-cf1-b'))?.code).toBeUndefined();
  });
});
