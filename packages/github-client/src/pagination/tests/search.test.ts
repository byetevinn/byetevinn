import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createGithubClient,
  searchPartitioned,
  SearchInterruptedError,
  splitTimeRange,
  type SearchOptions,
  type Transport,
  type TransportRequest,
  type TransportResponse,
} from '../../index.js';

interface Item {
  id: number;
  t: number;
  repo: string;
}
const item = z.object({ id: z.number(), t: z.number(), repo: z.string() });
const keyOf = (i: Item): string => String(i.id);
const DAY = Date.parse('2026-01-01T00:00:00Z');
const retry = { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 };
const env = { sleep: async () => {}, random: () => 0, now: () => 0 };

interface Hooks {
  incomplete?: (req: number) => boolean;
  fail?: (q: string, req: number) => TransportResponse | null;
  mutate?: (items: Item[], req: number) => Item[];
  totalDrift?: (page: number) => number;
  trim?: (slice: Item[], req: number, page: number) => Item[];
}

function fakeSearch(
  all: Item[],
  hooks: Hooks = {},
): { transport: Transport; requests: () => number; queries: string[] } {
  let n = 0;
  const queries: string[] = [];
  const transport: Transport = async (req: TransportRequest) => {
    n++;
    const q = String(req.params?.['q']);
    queries.push(q);
    const failure = hooks.fail?.(q, n);
    if (failure) return failure;
    const [, from, to] = /created:(\S+)\.\.(\S+)/.exec(q) ?? [];
    const repo = /repo:(\S+)/.exec(q)?.[1];
    const a = Date.parse(from ?? '');
    const b = Date.parse(to ?? '');
    let hits = all
      .filter((i) => i.t >= a && i.t <= b && (!repo || i.repo === repo))
      .sort((x, y) => x.id - y.id);
    if (hooks.mutate) hits = hooks.mutate(hits, n);
    const page = req.params?.['page'] as number;
    let slice = hits.slice(0, 1000).slice((page - 1) * 100, page * 100);
    if (hooks.trim) slice = hooks.trim(slice, n, page);
    const drift = hooks.totalDrift?.(page) ?? 0;
    return {
      status: 200,
      headers: {},
      data: {
        total_count: hits.length + drift,
        incomplete_results: hooks.incomplete?.(n) ?? false,
        items: slice,
      },
    };
  };
  return { transport, requests: () => n, queries };
}

const mk = (count: number, tOf: (i: number) => number, repo = 'a'): Item[] =>
  Array.from({ length: count }, (_, i) => ({ id: i + 1, t: tOf(i), repo }));

const run = (all: Item[], hooks?: Hooks, extra: Partial<SearchOptions<Item>> = {}) => {
  const fake = fakeSearch(all, hooks);
  const client = createGithubClient({ transport: fake.transport, retry, env });
  const p = searchPartitioned(
    client,
    '/search/issues',
    'author:x',
    { from: '2026-01-01', to: '2026-01-03' },
    item,
    {
      keyOf,
      ...extra,
    },
  );
  return { p, fake };
};

describe('splitTimeRange', () => {
  it('halves without gaps or overlap and stops at one second', () => {
    const r = splitTimeRange({ fromMs: DAY, toMs: DAY + 9000 })!;
    expect(r[1].fromMs - r[0].toMs).toBe(1000);
    expect(r[0].fromMs).toBe(DAY);
    expect(r[1].toMs).toBe(DAY + 9000);
    expect(splitTimeRange({ fromMs: DAY, toMs: DAY + 500 })).toBeNull();
  });
});

describe('searchPartitioned coverage', () => {
  it('collects everything above 1000 results and reports a complete result', async () => {
    const all = mk(2500, (i) => DAY + i * 90_000); // spread over ~2.6 days
    const { p } = run(all);
    const res = await p;
    expect(res.items).toHaveLength(2500);
    expect(res.complete).toBe(true);
    expect(res.gaps).toEqual([]);
  });

  it('handles more than 1000 results inside a single day by sub-day partitioning', async () => {
    const all = mk(1800, (i) => DAY + i * 40_000); // all within day 1 (20 h)
    const res = await run(all).p;
    expect(res.items).toHaveLength(1800);
    expect(res.complete).toBe(true);
  });

  it('flags cap-exceeded when one second holds more than the cap and no fallback exists', async () => {
    const all = mk(1500, () => DAY + 5000);
    const res = await run(all).p;
    expect(res.complete).toBe(false);
    expect(res.gaps.map((g) => g.reason)).toContain('cap-exceeded');
    expect(res.items.length).toBeLessThanOrEqual(1000);
  });

  it('uses source fallback partitions when available', async () => {
    const all = [
      ...mk(750, () => DAY + 5000, 'a'),
      ...mk(750, () => DAY + 5000, 'b').map((i) => ({ ...i, id: i.id + 10_000 })),
    ];
    const res = await run(all, undefined, { fallbackQualifiers: ['repo:a', 'repo:b'] }).p;
    expect(res.items).toHaveLength(1500);
    expect(res.complete).toBe(true);
  });

  it('retries incomplete_results and recovers', async () => {
    const all = mk(50, (i) => DAY + i * 1000);
    const { p, fake } = run(all, { incomplete: (n) => n === 1 });
    const res = await p;
    expect(res.complete).toBe(true);
    expect(fake.requests()).toBe(2);
  });

  it('declares a gap when incomplete_results persists (bounded retries)', async () => {
    const all = mk(50, (i) => DAY + i * 1000);
    const { p, fake } = run(all, { incomplete: () => true }, { incompleteRetries: 2 });
    const res = await p;
    expect(res.gaps.map((g) => g.reason)).toContain('incomplete-results');
    expect(res.complete).toBe(false);
    expect(res.items).toHaveLength(50);
    expect(fake.requests()).toBe(3);
  });

  it('deduplicates items repeated across partitions', async () => {
    const all = mk(1200, (i) => DAY + i * 100_000);
    const res = await run(all, { mutate: (hits) => [...hits, ...hits.slice(0, 5)] }).p;
    expect(new Set(res.items.map((i) => i.id)).size).toBe(res.items.length);
    expect(res.items).toHaveLength(1200);
  });

  it('flags results that changed during pagination', async () => {
    const all = mk(250, (i) => DAY + i * 1000);
    const res = await run(all, { totalDrift: (page) => (page >= 2 ? 3 : 0) }).p;
    expect(res.gaps.map((g) => g.reason)).toContain('changed-during-pagination');
    expect(res.complete).toBe(false);
  });

  it('flags short pages before the expected end', async () => {
    const all = mk(250, (i) => DAY + i * 1000);
    const res = await run(all, { trim: (sl, _n, page) => (page === 2 ? sl.slice(0, 60) : sl) }).p;
    expect(res.gaps.map((g) => g.reason)).toContain('pagination-short');
    expect(res.complete).toBe(false);
    expect(res.items).toHaveLength(210); // useful partial result is kept
  });

  it('retries a short last page and recovers', async () => {
    const all = mk(150, (i) => DAY + i * 1000);
    const { p, fake } = run(all, { trim: (sl, n, page) => (page === 2 && n === 2 ? [] : sl) });
    const res = await p;
    expect(res.complete).toBe(true);
    expect(fake.requests()).toBe(3);
  });

  it('flags incomplete_results on intermediate and last pages, not only the first', async () => {
    const all = mk(250, (i) => DAY + i * 1000);
    for (const bad of [2, 3]) {
      const res = await run(
        all,
        { incomplete: (n) => n === bad || n === bad + 1 || n === bad + 2 },
        {
          incompleteRetries: 1,
        },
      ).p;
      expect(res.gaps.map((g) => g.reason)).toContain('incomplete-results');
      expect(res.complete).toBe(false);
    }
  });

  it('flags duplicates between pages as a coverage mismatch', async () => {
    const all = mk(250, (i) => DAY + i * 1000);
    const res = await run(all, {
      trim: (sl, _n, page) => (page === 2 ? all.slice(0, sl.length) : sl),
    }).p;
    expect(res.gaps.map((g) => g.reason)).toContain('coverage-mismatch');
    expect(res.complete).toBe(false);
  });

  it('does not treat overlap between fallback sources as loss', async () => {
    const shared = mk(100, () => DAY + 5000, 'a');
    const all = [
      ...shared,
      ...mk(700, () => DAY + 5000, 'a').map((i) => ({ ...i, id: i.id + 100 })),
      ...mk(700, () => DAY + 5000, 'b').map((i) => ({ ...i, id: i.id + 10_000 })),
    ];
    const res = await run(all, undefined, { fallbackQualifiers: ['repo:a', 'repo:b'] }).p;
    expect(res.items).toHaveLength(1500);
    expect(res.complete).toBe(true);
  });

  it('flags an incomplete fallback when sources do not cover the universe', async () => {
    const all = [
      ...mk(750, () => DAY + 5000, 'a'),
      ...mk(750, () => DAY + 5000, 'c').map((i) => ({ ...i, id: i.id + 10_000 })),
    ];
    const res = await run(all, undefined, { fallbackQualifiers: ['repo:a', 'repo:b'] }).p;
    expect(res.gaps.map((g) => g.reason)).toContain('fallback-incomplete');
    expect(res.complete).toBe(false);
  });
});

describe('searchPartitioned budget', () => {
  it('never sends a request above the budget, fallbacks and retries included', async () => {
    const all = [
      ...mk(750, () => DAY + 5000, 'a'),
      ...mk(750, () => DAY + 5000, 'b').map((i) => ({ ...i, id: i.id + 10_000 })),
    ];
    for (const maxRequests of [1, 2, 5, 12, 20]) {
      const { p, fake } = run(
        all,
        { incomplete: (n) => n % 3 === 0 },
        {
          maxRequests,
          fallbackQualifiers: ['repo:a', 'repo:b'],
        },
      );
      const res = await p;
      expect(fake.requests()).toBeLessThanOrEqual(maxRequests);
      expect(res.requests).toBeLessThanOrEqual(maxRequests);
      if (res.requests === maxRequests) expect(res.complete).toBe(false);
    }
  });

  it('does not paginate ranges that will be split again', async () => {
    const all = mk(2500, (i) => DAY + i * 90_000);
    const { p, fake } = run(all);
    await p;
    // 1 probe for the oversized root + children; a root paginated to the cap would add 9 pages.
    const rootPages = fake.queries.filter((q) =>
      q.includes('2026-01-01T00:00:00Z..2026-01-03T23:59:59Z'),
    );
    expect(rootPages).toHaveLength(1);
  });

  it('reports logical and transport requests separately', async () => {
    const all = mk(10, (i) => DAY + i * 1000);
    const res = await run(all).p;
    expect(res.requests).toBe(1);
    expect(res.transportRequests).toBe(1);
  });

  it('rejects invalid budget parameters', async () => {
    const fake = fakeSearch([]);
    const client = createGithubClient({ transport: fake.transport, retry, env });
    const r = { from: '2026-01-01', to: '2026-01-01' };
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      await expect(
        searchPartitioned(client, '/s', 'q', r, item, { keyOf, maxRequests: bad }),
      ).rejects.toThrow(RangeError);
    }
    await expect(
      searchPartitioned(client, '/s', 'q', r, item, { keyOf, incompleteRetries: 99 }),
    ).rejects.toThrow(RangeError);
    expect(fake.requests()).toBe(0);
  });
});

describe('searchPartitioned failures and bounds', () => {
  it('records a partial failure as a gap and keeps collecting', async () => {
    const all = mk(1500, (i) => DAY + i * 150_000);
    let failed = false;
    const res = await run(all, {
      fail: (q, n) => {
        if (n > 1 && !failed && q.includes('T') && n === 3) {
          failed = true;
          return { status: 502, headers: {}, data: null };
        }
        return null;
      },
    }).p;
    expect(res.gaps.map((g) => g.reason)).toContain('partial-failure');
    expect(res.complete).toBe(false);
    expect(res.items.length).toBeGreaterThan(0);
  });

  it('interrupts on rate limit with the partial result attached', async () => {
    const all = mk(1500, (i) => DAY + i * 150_000);
    const { p } = run(all, {
      fail: (_q, n) =>
        n === 4 ? { status: 403, headers: { 'retry-after': '60' }, data: null } : null,
    });
    const err = await p.catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SearchInterruptedError);
    const partial = (err as SearchInterruptedError<Item>).partial;
    expect((err as SearchInterruptedError<Item>).kind).toBe('rate-limited');
    expect(partial.items.length).toBeGreaterThan(0);
    expect(partial.complete).toBe(false);
    expect(partial.gaps.map((g) => g.reason)).toContain('partial-failure');
  });

  it('is bounded by a request budget and reports what was skipped', async () => {
    const all = mk(5000, (i) => DAY + i * 50_000);
    const { p, fake } = run(all, undefined, { maxRequests: 12 });
    const res = await p;
    expect(fake.requests()).toBeLessThanOrEqual(12 + 1);
    expect(res.gaps.map((g) => g.reason)).toContain('budget-exhausted');
    expect(res.complete).toBe(false);
  });

  it('rejects invalid ranges', async () => {
    const fake = fakeSearch([]);
    const client = createGithubClient({ transport: fake.transport, retry, env });
    await expect(
      searchPartitioned(client, '/s', 'q', { from: '2026-02-01', to: '2026-01-01' }, item, {
        keyOf,
      }),
    ).rejects.toThrow(RangeError);
    await expect(
      searchPartitioned(client, '/s', 'q', { from: 'nope', to: '2026-01-01' }, item, { keyOf }),
    ).rejects.toThrow(RangeError);
  });

  it('empty result is complete', async () => {
    const res = await run([]).p;
    expect(res).toMatchObject({ items: [], gaps: [], complete: true });
  });
});
