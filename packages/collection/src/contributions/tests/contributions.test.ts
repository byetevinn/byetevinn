import { describe, expect, it } from 'vitest';
import { createGithubClient, type Transport } from '@byetevinn/github-client';
import {
  DEFAULT_TARGET_LOGIN,
  IdentityError,
  fetchOfficialContributions,
  yearWindows,
} from '../../index.js';

const collection = (over = {}) => ({
  totalCommitContributions: 3,
  totalPullRequestContributions: 2,
  totalPullRequestReviewContributions: 1,
  totalIssueContributions: 0,
  restrictedContributionsCount: 7,
  contributionCalendar: {
    totalContributions: 13,
    weeks: [{ contributionDays: [{ date: '2026-01-01', contributionCount: 4 }] }],
  },
  ...over,
});

interface World {
  viewer: string;
  users: Record<string, ReturnType<typeof collection>>;
}

function fakeGraphql(world: World, seen: string[] = []): Transport {
  return async (req) => {
    const vars = (req.params?.['variables'] ?? {}) as { login: string };
    seen.push(vars.login);
    const user = world.users[vars.login.toLowerCase()];
    return {
      status: 200,
      headers: {},
      data: {
        data: {
          viewer: { login: world.viewer },
          user: user ? { login: vars.login, contributionsCollection: user } : null,
          rateLimit: { cost: 1 },
        },
      },
    };
  };
}

const NOW = () => Date.parse('2026-06-15T00:00:00Z');
const client = (t: Transport) => createGithubClient({ transport: t });
const run = (t: Transport, opts = {}) =>
  fetchOfficialContributions(client(t), '2026-01-01T00:00:00Z', '2026-06-01T00:00:00Z', {
    now: NOW,
    ...opts,
  });

describe('target identity (F04)', () => {
  it('defaults to the configured target and queries that login, not the viewer', async () => {
    const seen: string[] = [];
    const res = await run(
      fakeGraphql(
        { viewer: 'other-person', users: { [DEFAULT_TARGET_LOGIN]: collection() } },
        seen,
      ),
    );
    expect(seen).toEqual([DEFAULT_TARGET_LOGIN]);
    expect(res.target).toBe(DEFAULT_TARGET_LOGIN);
  });

  it("own credential: restricted count is available, mode 'self' (case-insensitive)", async () => {
    const res = await run(fakeGraphql({ viewer: 'ByeTevinn', users: { byetevinn: collection() } }));
    expect(res.accessMode).toBe('self');
    expect(res.windows[0]).toMatchObject({
      commits: 3,
      pullRequests: 2,
      reviews: 1,
      issues: 0,
      restricted: 7,
      total: 13,
    });
  });

  it("another identity's credential: never attributes viewer data; restricted is unavailable, not zero", async () => {
    const world = {
      viewer: 'someone-else',
      users: {
        byetevinn: collection(),
        'someone-else': collection({ totalCommitContributions: 999 }),
      },
    };
    const res = await run(fakeGraphql(world));
    expect(res.accessMode).toBe('other');
    expect(res.authenticated).toBe('someone-else');
    expect(res.windows[0]?.commits).toBe(3);
    expect(res.windows[0]?.restricted).toBeNull();
  });

  it('fails explicitly for a missing target instead of falling back to the viewer', async () => {
    const err = await run(
      fakeGraphql({ viewer: 'someone-else', users: { 'someone-else': collection() } }),
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IdentityError);
    expect((err as IdentityError).code).toBe('TARGET_NOT_FOUND');
  });

  it('detects a mismatching login returned by the API', async () => {
    const t: Transport = async () => ({
      status: 200,
      headers: {},
      data: {
        data: {
          viewer: { login: 'v' },
          user: { login: 'not-the-target', contributionsCollection: collection() },
        },
      },
    });
    await expect(run(t)).rejects.toMatchObject({ code: 'TARGET_MISMATCH' });
  });

  it('rejects malformed target logins before any request', async () => {
    const seen: string[] = [];
    const t = fakeGraphql({ viewer: 'v', users: {} }, seen);
    for (const bad of ['', 'a b', '-lead', 'x'.repeat(40), 'a/b', 'a"b']) {
      await expect(run(t, { targetLogin: bad })).rejects.toMatchObject({ code: 'INVALID_TARGET' });
    }
    expect(seen).toEqual([]);
  });

  it('propagates unavailable data and unauthenticated access as errors (no zero fallback)', async () => {
    const unauth: Transport = async () => ({ status: 401, headers: {}, data: null });
    await expect(run(unauth)).rejects.toMatchObject({ kind: 'unauthorized' });
    const partial: Transport = async () => ({
      status: 200,
      headers: {},
      data: { data: { viewer: { login: 'v' }, user: null }, errors: [{ type: 'FORBIDDEN' }] },
    });
    await expect(run(partial)).rejects.toMatchObject({ kind: 'partial' });
  });
});

describe('date windows and boundaries', () => {
  it('produces contiguous, non-overlapping windows of at most one year', () => {
    const w = yearWindows('2023-06-01T00:00:00Z', '2025-03-01T00:00:00Z');
    expect(w).toHaveLength(2);
    expect(w[0]?.[0]).toBe('2023-06-01T00:00:00.000Z');
    expect(Date.parse(w[1]![0]) - Date.parse(w[0]![1])).toBe(1000);
    expect(w[1]?.[1]).toBe('2025-03-01T00:00:00.000Z');
    for (const [a, b] of w) expect(Date.parse(b) - Date.parse(a)).toBeLessThan(366 * 86_400_000);
  });

  it('handles leap days and single-window spans', () => {
    expect(yearWindows('2024-02-29T00:00:00Z', '2025-02-27T00:00:00Z')).toHaveLength(1);
    expect(yearWindows('2024-02-29T00:00:00Z', '2025-06-01T00:00:00Z')).toHaveLength(2);
  });

  it('rejects inverted or invalid ranges', () => {
    expect(() => yearWindows('2026-02-01T00:00:00Z', '2026-01-01T00:00:00Z')).toThrow(
      IdentityError,
    );
    expect(() => yearWindows('nope', '2026-01-01T00:00:00Z')).toThrow(IdentityError);
  });

  it('clamps the end of the span to now (no future data requested)', async () => {
    const froms: string[] = [];
    const t: Transport = async (req) => {
      froms.push(String((req.params?.['variables'] as { to: string }).to));
      return {
        status: 200,
        headers: {},
        data: {
          data: {
            viewer: { login: 'byetevinn' },
            user: { login: 'byetevinn', contributionsCollection: collection() },
          },
        },
      };
    };
    await fetchOfficialContributions(client(t), '2026-01-01T00:00:00Z', '2030-01-01T00:00:00Z', {
      now: NOW,
    });
    expect(froms.at(-1)).toBe('2026-06-15T00:00:00.000Z');
  });

  it('aggregates multi-window collections in order', async () => {
    const res = await fetchOfficialContributions(
      client(fakeGraphql({ viewer: 'byetevinn', users: { byetevinn: collection() } })),
      '2024-01-01T00:00:00Z',
      '2026-03-01T00:00:00Z',
      { now: NOW },
    );
    expect(res.windows).toHaveLength(3);
    expect(res.windows[0]!.from < res.windows[1]!.from).toBe(true);
  });
});
