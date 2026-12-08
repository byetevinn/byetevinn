import { describe, expect, it } from 'vitest';
import {
  budgetedTransport,
  createBudget,
  createGithubClient,
  type Transport,
} from '@byetevinn/github-client';
import {
  accountCommitsCollector,
  accountIssuesCollector,
  accountPrsCollector,
  accountReviewsCollector,
} from '../account-collectors.js';

const WHO = { login: 'me', emails: ['me@example.com'], excludedLogins: [] };
const opts = (extra = {}) => ({ login: 'me', who: WHO, ...extra });
const ok = (data: unknown) => ({ status: 200, headers: {}, data });

async function drain(
  makeCollector: (
    client: ReturnType<typeof createGithubClient>,
  ) => ReturnType<typeof accountCommitsCollector>,
  transport: Transport,
  knownIds = new Set<string>(),
  budgetLimit = 100,
) {
  const budget = createBudget({ rest: budgetLimit, graphql: budgetLimit });
  const client = createGithubClient({
    transport: budgetedTransport(transport, budget),
    env: { sleep: async () => undefined, random: () => 0.5, now: Date.now },
  });
  const collector = makeCollector(client);
  const events: any[] = [];
  const gaps: any[] = [];
  let cursor: string | null = null;
  const known = async (refs: Array<{ id: string; occurredAt: string }>) =>
    new Map(
      refs
        .filter((r) => knownIds.has(r.id))
        .map((r) => [
          r.id,
          {
            id: r.id,
            kind: 'commit.authored' as const,
            occurredAt: r.occurredAt,
            sourceId: 'repo:1',
            updatedAt: r.occurredAt,
          },
        ]),
    );
  for (let i = 0; i < 50; i++) {
    const res = await collector.collect({
      sourceId: 'account:me',
      window: { from: '2026-01-01T03:00:00Z', to: '2026-12-05T02:59:59Z' },
      cursor,
      budget,
      known,
    });
    events.push(...res.events);
    gaps.push(...res.gaps);
    cursor = res.cursor;
    if (!cursor || res.pausedByBudget) return { events, gaps, cursor, paused: res.pausedByBudget };
  }
  throw new Error('did not finish');
}

describe('account-first Search collectors', () => {
  it('splits windows > 900 results adaptively and deduplicates known commits without overwriting stats', async () => {
    const transport: Transport = async (req) => {
      const q = String(req.params?.q ?? '');
      if (q.includes('2026-01-01T03:00:00Z..2026-12-05T02:59:59Z')) {
        return ok({ total_count: 1500, incomplete_results: false, items: [] });
      }
      if (q.includes('2026-01-01T03:00:00Z..')) {
        return ok({
          total_count: 1,
          incomplete_results: false,
          items: [
            {
              sha: 'sha-already-owned',
              commit: { author: { date: '2026-02-01T12:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
          ],
        });
      }
      return ok({
        total_count: 1,
        incomplete_results: false,
        items: [
          {
            sha: 'sha-org-commit',
            commit: { author: { date: '2026-10-01T12:00:00-03:00' } },
            author: { login: 'me' },
            committer: { login: 'me' },
          },
        ],
      });
    };
    const known = new Set(['commit.authored:global:sha-already-owned']);
    const out = await drain((c) => accountCommitsCollector(c, opts()), transport, known);
    expect(out.gaps).toEqual([]);
    expect(out.events.map((e) => e.id)).toEqual(['commit.authored:global:sha-org-commit']);
  });

  it('enriches eligible account commits with bounded code stats and skips third-party private', async () => {
    const detailCalls: string[] = [];
    const transport: Transport = async (req) => {
      if (req.url === '/search/commits') {
        return ok({
          total_count: 3,
          incomplete_results: false,
          items: [
            {
              sha: 'sha-1',
              repository: { full_name: 'my-org/app', private: true },
              commit: { message: 'feat: one', author: { date: '2026-03-01T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
            {
              sha: 'sha-2',
              repository: { full_name: 'my-org/app', private: true },
              commit: { message: 'feat: two', author: { date: '2026-03-01T11:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
            {
              sha: 'sha-priv-3p',
              repository: { full_name: 'other/priv', private: true },
              commit: { message: 'feat: priv', author: { date: '2026-03-01T12:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
            },
          ],
        });
      }
      detailCalls.push(req.url);
      return ok({
        stats: { additions: 10, deletions: 2 },
        files: [{ filename: 'src/index.ts', additions: 10, deletions: 2 }],
      });
    };
    const out = await drain(
      (c) =>
        accountCommitsCollector(c, {
          ...opts({ authorizedOrgLogins: new Set(['my-org']) }),
          enrichCodeStats: { methodologyVersion: 'v1', maxPerRun: 1 },
        }),
      transport,
    );
    expect(detailCalls).toEqual(['/repos/my-org/app/commits/sha-1']);
    expect(out.events.find((e) => e.id.endsWith('sha-1'))?.code?.adjAdded).toBe(10);
    expect(out.events.find((e) => e.id.endsWith('sha-2'))?.code).toBeUndefined();
    expect(out.events.find((e) => e.id.endsWith('sha-priv-3p'))?.code).toBeUndefined();
  });

  it('records an explicit gap when an indivisible <=1s window still hits search-limit or incomplete', async () => {
    const transport: Transport = async () =>
      ok({ total_count: 1200, incomplete_results: true, items: [] });
    const client = createGithubClient({ transport });
    const res = await accountCommitsCollector(client, opts()).collect({
      sourceId: 'account:me',
      window: { from: '2026-01-01T03:00:00Z', to: '2026-01-01T03:00:01Z' },
      cursor: null,
      budget: createBudget({ rest: 10, graphql: 10 }),
      known: async () => new Map(),
    });
    expect(res.gaps).toEqual([
      { from: '2026-01-01T03:00:00Z', to: '2026-01-01T03:00:01Z', reason: 'incomplete-results' },
    ]);
  });

  it('collects org PRs (created, old-created merged now, closed-unmerged) and skips own disclosed repos', async () => {
    const transport: Transport = async (req) => {
      const q = String(req.params?.q ?? '');
      if (q.includes('created:')) {
        return ok({
          total_count: 2,
          incomplete_results: false,
          items: [
            {
              id: 10,
              number: 1,
              repository_url: 'https://api.github.com/repos/me/own-repo',
              created_at: '2026-03-01T12:00:00Z',
              updated_at: '2026-03-01T12:00:00Z',
              user: { login: 'me' },
              pull_request: { merged_at: null },
            },
            {
              id: 11,
              number: 2,
              repository_url: 'https://api.github.com/repos/org/secret-proj',
              created_at: '2026-03-02T12:00:00Z',
              updated_at: '2026-03-02T12:00:00Z',
              user: { login: 'me' },
              pull_request: { merged_at: null },
            },
          ],
        });
      }
      if (q.includes('merged:')) {
        return ok({
          total_count: 1,
          incomplete_results: false,
          items: [
            {
              id: 12,
              number: 3,
              repository_url: 'https://api.github.com/repos/org/secret-proj',
              created_at: '2025-12-20T12:00:00Z',
              updated_at: '2026-01-05T12:00:00Z',
              user: { login: 'me' },
              pull_request: { merged_at: '2026-01-05T12:00:00Z' },
            },
          ],
        });
      }
      return ok({
        total_count: 1,
        incomplete_results: false,
        items: [
          {
            id: 13,
            number: 4,
            repository_url: 'https://api.github.com/repos/org/secret-proj',
            created_at: '2026-04-01T12:00:00Z',
            updated_at: '2026-04-02T12:00:00Z',
            closed_at: '2026-04-02T12:00:00Z',
            user: { login: 'me' },
            pull_request: { merged_at: null },
          },
        ],
      });
    };
    const out = await drain(
      (c) => accountPrsCollector(c, opts({ ownDisclosedRepoFullNames: new Set(['me/own-repo']) })),
      transport,
    );
    expect(out.events.map((e) => e.kind)).toEqual([
      'pr.created',
      'pr.merged.authored',
      'pr.closed-unmerged.authored',
    ]);
    expect(JSON.stringify(out)).not.toContain('secret-proj');
  });

  it('fetches actual submitted reviews (not 1-per-PR) and records gap on 403', async () => {
    const transport: Transport = async (req) => {
      if (req.url === '/search/issues') {
        return ok({
          total_count: 2,
          incomplete_results: false,
          items: [
            {
              id: 20,
              number: 5,
              repository_url: 'https://api.github.com/repos/org/a',
              created_at: '2026-02-01T12:00:00Z',
              updated_at: '2026-02-02T12:00:00Z',
              user: { login: 'other' },
            },
            {
              id: 21,
              number: 6,
              repository_url: 'https://api.github.com/repos/org/locked',
              created_at: '2026-02-01T12:00:00Z',
              updated_at: '2026-02-02T12:00:00Z',
              user: { login: 'other' },
            },
          ],
        });
      }
      if (req.url.includes('/org/locked/')) {
        return { status: 403, headers: {}, data: { message: 'Forbidden' } };
      }
      return ok([
        {
          id: 101,
          state: 'COMMENTED',
          submitted_at: '2026-02-02T10:00:00Z',
          user: { login: 'me' },
        },
        { id: 102, state: 'APPROVED', submitted_at: '2026-02-02T11:00:00Z', user: { login: 'me' } },
        { id: 103, state: 'PENDING', submitted_at: '2026-02-02T12:00:00Z', user: { login: 'me' } },
      ]);
    };
    const out = await drain((c) => accountReviewsCollector(c, opts()), transport);
    expect(out.events.map((e) => e.id)).toEqual([
      'review.submitted:account:me:101',
      'review.submitted:account:me:102',
    ]);
    expect(out.gaps.map((g) => g.reason)).toEqual(['review-access-restricted']);
  });

  it('collects issues and pauses cleanly on budget exhaustion', async () => {
    const transport: Transport = async () =>
      ok({
        total_count: 1,
        incomplete_results: false,
        items: [
          {
            id: 30,
            number: 9,
            repository_url: 'https://api.github.com/repos/org/b',
            created_at: '2026-01-10T12:00:00Z',
            updated_at: '2026-01-11T12:00:00Z',
            closed_at: '2026-01-11T12:00:00Z',
            user: { login: 'me' },
          },
        ],
      });
    const paused = await drain((c) => accountIssuesCollector(c, opts()), transport, new Set(), 1);
    expect(paused.paused).toBe(true);
    expect(paused.cursor).toBeTruthy();
    const full = await drain((c) => accountIssuesCollector(c, opts()), transport);
    expect(full.events.map((e) => e.kind)).toEqual(['issue.created', 'issue.closed.authored']);
  });

  it('pauses cleanly with resumable cursor on Search 403 secondary rate limit', async () => {
    const transport: Transport = async () => ({
      status: 403,
      headers: { 'x-ratelimit-remaining': '19' },
      data: { message: 'secondary rate limit' },
    });
    const paused = await drain((c) => accountCommitsCollector(c, opts()), transport);
    expect(paused.paused).toBe(true);
    expect(paused.cursor).toBeTruthy();
  });
});
