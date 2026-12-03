import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createGithubClient, searchPartitioned, splitRange, type Transport } from './index.js';

describe('splitRange', () => {
  it('halves a range without gaps or overlap', () => {
    expect(splitRange({ from: '2026-01-01', to: '2026-01-04' })).toEqual([
      { from: '2026-01-01', to: '2026-01-02' },
      { from: '2026-01-03', to: '2026-01-04' },
    ]);
  });
  it('returns null for a single day', () => {
    expect(splitRange({ from: '2026-01-01', to: '2026-01-01' })).toBeNull();
  });
});

describe('searchPartitioned', () => {
  // Synthetic world: 1200 items on 2026-01-01..2026-01-02, 600 per day.
  const transport: Transport = async (req) => {
    const q = String(req.params?.['q']);
    const [, from, to] = /created:(\S+)\.\.(\S+)/.exec(q) ?? [];
    const days = from === to ? 1 : 2;
    const total = days * 600;
    const page = req.params?.['page'] as number;
    const start = (page - 1) * 100;
    const n = Math.max(0, Math.min(100, Math.min(total, 1000) - start));
    return {
      status: 200,
      headers: {},
      data: { total_count: total, items: Array(n).fill({ id: 1 }) },
    };
  };
  const item = z.object({ id: z.number() });

  it('splits ranges above the 1000 cap to keep coverage complete', async () => {
    const c = createGithubClient({ transport });
    const res = await searchPartitioned(
      c,
      '/search/issues',
      'author:x',
      { from: '2026-01-01', to: '2026-01-02' },
      item,
    );
    expect(res.items).toHaveLength(1200);
    expect(res.truncatedDays).toEqual([]);
  });

  it('reports truncation when a single day exceeds the cap', async () => {
    const big: Transport = async (req) => {
      const page = req.params?.['page'] as number;
      return {
        status: 200,
        headers: {},
        data: { total_count: 1500, items: Array(page <= 10 ? 100 : 0).fill({ id: 1 }) },
      };
    };
    const c = createGithubClient({ transport: big });
    const res = await searchPartitioned(
      c,
      '/s',
      'q',
      { from: '2026-01-01', to: '2026-01-01' },
      item,
    );
    expect(res.items).toHaveLength(1000);
    expect(res.truncatedDays).toEqual(['2026-01-01']);
  });
});
