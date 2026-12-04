import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { runPipeline } from '../pipeline.js';
import { mergeGaps, unresolvedAfter } from '../runner.js';
import { simulatedCollector } from '../../collectors/simulation/simulate.js';
import { SRC, T0, approved, cfg } from '../../../tests/helpers/pipeline-testkit.js';
import type { CollectRequest, CollectResult, Collector, Gap } from '../../collectors/types.js';

const ONE = {
  sources: [SRC[0]!],
  authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
};
const GAP = (n: number): Gap => ({
  from: `2026-03-0${n}T00:00:00Z`,
  to: `2026-03-0${n}T23:59:59Z`,
  reason: `g${n}`,
});

/** Adds gaps to chosen calls (1-based) and can fail on one call. */
function gappy(gaps: Record<number, Gap[]>, failAt = -1): Collector {
  const inner = simulatedCollector('commits');
  let n = 0;
  return {
    ...inner,
    async collect(r: CollectRequest): Promise<CollectResult> {
      n++;
      if (n === failAt) throw Object.assign(new Error('x'), { kind: 'timeout' });
      const res = await inner.collect(r);
      return { ...res, gaps: [...res.gaps, ...(gaps[n] ?? [])] };
    },
  };
}
const commitsStatus = (fs: ReturnType<typeof createMemoryFs>): string =>
  approved(fs).coverage.find((c: { source: string }) => c.source === 'commits').status;
async function gapsOf(fs: ReturnType<typeof createMemoryFs>, name: string): Promise<string[]> {
  const s = await openStore(fs, { owner: 'r', methodologyVersion: 'm1', now: () => T0 + 10 ** 10 });
  const cp = await s.loadCheckpoint(name, 'sim:1');
  await s.close();
  return (cp?.gaps ?? []).map((g) => g.reason).sort();
}
const run = (fs: ReturnType<typeof createMemoryFs>, c: Collector, over = {}) =>
  runPipeline(cfg(fs, { ...ONE, collectors: [c], initialDays: 900, ...over }));

describe('F18: gaps survive pagination, interruption and resume', () => {
  it('keeps a first-page gap when the last page is clean', async () => {
    const fs = createMemoryFs();
    const r = await run(fs, gappy({ 1: [GAP(1)] }));
    expect(r.gaps).toBe(1);
    expect(await gapsOf(fs, 'sim-commits')).toEqual(['g1']);
    expect(commitsStatus(fs)).toBe('partial');
    expect(r.exitCode).toBe(2);
  });
  it('keeps intermediate and multiple gaps', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({ 2: [GAP(2)], 3: [GAP(3), GAP(4)] }));
    expect(await gapsOf(fs, 'sim-commits')).toEqual(['g2', 'g3', 'g4']);
  });
  it('a window without gaps stays complete', async () => {
    const fs = createMemoryFs();
    const r = await run(fs, gappy({}));
    expect(r.exitCode).toBe(0);
    expect(commitsStatus(fs)).toBe('complete');
  });
  it('persists gaps of committed pages across a failure and restores them on resume', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({ 1: [GAP(1)] }, 2));
    expect(await gapsOf(fs, 'sim-commits')).toEqual(['g1']); // page 1 committed before the crash
    await run(fs, gappy({}), { now: () => T0 + 60_000 });
    expect(await gapsOf(fs, 'sim-commits')).toEqual(['g1']); // not dropped because the retry succeeded
    expect(commitsStatus(fs)).toBe('partial');
  });
  it('a later successful sync does not erase a gap outside or only overlapping its window', async () => {
    const fs = createMemoryFs();
    await run(
      fs,
      gappy({ 1: [{ from: '2025-01-01T00:00:00Z', to: '2025-01-02T00:00:00Z', reason: 'old' }] }),
    );
    await run(fs, gappy({}), { now: () => T0 + 86_400_000, initialDays: 5 });
    expect(await gapsOf(fs, 'sim-commits')).toEqual(['old']);
    expect(
      unresolvedAfter([{ from: '2026-03-01T00:00:00Z', to: '2026-03-05T00:00:00Z', reason: 'x' }], {
        from: '2026-03-03T00:00:00Z',
        to: '2026-03-09T00:00:00Z',
      }),
    ).toHaveLength(1);
    expect(mergeGaps([GAP(1)], [GAP(1), GAP(2)])).toHaveLength(2);
  });
  it('backfill keeps gaps of every window and is never complete with them', async () => {
    const fs = createMemoryFs();
    const range = { from: '2025-10-01T00:00:00Z', to: '2026-03-01T23:59:59Z' };
    const r = await run(
      fs,
      gappy({
        1: [{ from: '2025-10-05T00:00:00Z', to: '2025-10-06T00:00:00Z', reason: 'g1' }],
        3: [{ from: '2025-12-05T00:00:00Z', to: '2025-12-06T00:00:00Z', reason: 'g2' }],
      }),
      { mode: 'backfill', range },
    );
    expect(r.exitCode).toBe(2);
    expect(await gapsOf(fs, 'sim-commits:backfill')).toEqual(['g1', 'g2']);
  });
});

describe('F23: reconciliation evidence', () => {
  const recon = (fs: ReturnType<typeof createMemoryFs>, c: Collector, days: number) =>
    run(fs, c, { mode: 'reconcile', reconcileDays: days, now: () => T0 + 3_600_000 });
  const GAP_RECENT: Gap = {
    from: '2026-03-08T00:00:00Z',
    to: '2026-03-08T23:59:59Z',
    reason: 'recent',
  };
  it('a complete reconciliation covering the gap resolves it in the coverage', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({ 1: [GAP_RECENT] }));
    expect(commitsStatus(fs)).toBe('partial');
    await recon(fs, gappy({}), 5);
    expect(commitsStatus(fs)).toBe('complete');
  });
  it('does not resolve with a partial reconciliation or one that misses the gap', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({ 1: [GAP_RECENT] }));
    await recon(fs, gappy({ 1: [GAP(1)] }), 5); // reconciliation itself has a gap
    expect(commitsStatus(fs)).toBe('partial');
    await recon(fs, gappy({}), 1); // window of one day does not contain the gap
    expect(commitsStatus(fs)).toBe('partial');
  });
  it('refuses to remove history when an enumeration returns nothing', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({}));
    const empty: Collector = {
      ...simulatedCollector('commits'),
      collect: async () => ({ events: [], remove: [], cursor: null, gaps: [] }),
    };
    const before = await (async () => {
      const s = await openStore(fs, {
        owner: 'r',
        methodologyVersion: 'm1',
        now: () => T0 + 10 ** 10,
      });
      const e = await s.loadEvents();
      await s.close();
      return e.length;
    })();
    const r = await recon(fs, empty, 20);
    expect(r.reconcile?.removed).toBe(0);
    expect(r.codes).toContain('suspicious-empty');
    const s = await openStore(fs, {
      owner: 'r',
      methodologyVersion: 'm1',
      now: () => T0 + 10 ** 10,
    });
    expect((await s.loadEvents()).length).toBe(before);
    await s.close();
  });
});

describe('F22: sync timestamps keep separate meanings', () => {
  const sync = (fs: ReturnType<typeof createMemoryFs>) => approved(fs).sync;
  const at = (n: number) => ({ now: () => T0 + n * 3_600_000 });
  it('keeps sync complete after reconcile resolves an earlier gap instead of resurrecting it', async () => {
    const fs = createMemoryFs();
    const s1 = await run(fs, gappy({ 1: [GAP(1)] }), at(0));
    expect(s1.coverage.find((c) => c.source === 'commits')?.status).toBe('partial');

    const rec = await run(fs, gappy({}), { mode: 'reconcile', reconcileDays: 60, ...at(1) });
    expect(rec.coverage.find((c) => c.source === 'commits')?.status).toBe('complete');

    const s2 = await run(fs, gappy({}), at(2));
    expect(s2.coverage.find((c) => c.source === 'commits')?.status).toBe('complete');
    expect(s2.exitCode).toBe(0);
  });
  it('a partial or failed attempt never advances the last full sync', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({}), at(0));
    expect(sync(fs)).toMatchObject({
      state: 'ok',
      lastFullSyncAt: '2026-03-10T15:00:00.000Z',
      lastPartialSyncAt: null,
    });
    await run(fs, gappy({ 1: [GAP(1)] }), at(1));
    expect(sync(fs)).toMatchObject({
      state: 'partial',
      lastFullSyncAt: '2026-03-10T15:00:00.000Z',
      lastPartialSyncAt: '2026-03-10T16:00:00.000Z',
      lastAttemptAt: '2026-03-10T16:00:00.000Z',
    });
    await run(fs, gappy({}, 1), at(2));
    expect(sync(fs)).toMatchObject({
      state: 'failed',
      lastFullSyncAt: '2026-03-10T15:00:00.000Z',
      lastAttemptAt: '2026-03-10T17:00:00.000Z',
    });
  });
  it('one finished collector among failures is partial, not a full sync', async () => {
    const fs = createMemoryFs();
    const boom: Collector = {
      ...simulatedCollector('prs'),
      collect: async () => {
        throw new Error('x');
      },
    };
    await runPipeline(cfg(fs, { collectors: [simulatedCollector('commits'), boom] }));
    expect(sync(fs)).toMatchObject({ state: 'partial', lastFullSyncAt: null });
  });
  it('only a full reconciliation sets its stamp; backfill touches no sync stamp', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({}), at(0));
    await run(fs, gappy({ 1: [GAP(1)] }), { mode: 'reconcile', reconcileDays: 5, ...at(1) });
    expect(sync(fs).lastFullReconcileAt).toBeNull();
    await run(fs, gappy({}), { mode: 'reconcile', reconcileDays: 5, ...at(2) });
    expect(sync(fs).lastFullReconcileAt).toBe('2026-03-10T17:00:00.000Z');
    const attempt = sync(fs).lastAttemptAt;
    await run(fs, gappy({}), {
      mode: 'backfill',
      range: { from: '2026-03-01T00:00:00Z', to: '2026-03-05T00:00:00Z' },
      ...at(3),
    });
    expect(sync(fs).lastAttemptAt).toBe(attempt);
  });
  it('never invents timestamps: a first failing run has no full or partial sync', async () => {
    const fs = createMemoryFs();
    await run(fs, gappy({}, 1));
    expect(sync(fs)).toMatchObject({
      state: 'failed',
      lastFullSyncAt: null,
      lastPartialSyncAt: null,
    });
  });
});

describe('backfill contiguous & disjoint window preservation', () => {
  async function loadCp(fs: ReturnType<typeof createMemoryFs>) {
    const s = await openStore(fs, {
      owner: 'r',
      methodologyVersion: 'm1',
      now: () => T0 + 10 ** 10,
    });
    const cp = await s.loadCheckpoint('sim-commits:backfill', 'sim:1');
    await s.close();
    return cp;
  }

  it('preserves cumulative window across adjacent intervals and an interrupted+resumed third interval', async () => {
    const fs = createMemoryFs();
    const c = simulatedCollector('commits');
    const r1 = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2022-01-01T00:00:00Z', to: '2022-12-31T23:59:59Z' },
    });
    expect(r1.exitCode).toBe(0);
    const r2 = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2023-01-01T00:00:00Z', to: '2023-12-31T23:59:59Z' },
    });
    expect(r2.exitCode).toBe(0);
    const cp2 = await loadCp(fs);
    expect(cp2?.window).toEqual({ from: '2022-01-01T00:00:00Z', to: '2023-12-31T23:59:59Z' });
    expect(cp2?.coveredThrough).toBe('2023-12-31T23:59:59Z');
    expect(cp2?.methodologyVersion).toBe('m1');

    // Third interval interrupted by budget exhaustion, then resumed to completion
    const r3a = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2024-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' },
      budget: 2,
    });
    expect(r3a.exitCode).toBe(2);
    const cp3a = await loadCp(fs);
    expect(cp3a?.window).toEqual({ from: '2022-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' });
    expect(cp3a?.state).toBe('running');

    const r3b = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2024-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' },
      budget: 50,
    });
    expect(r3b.exitCode).toBe(0);
    const cp3b = await loadCp(fs);
    expect(cp3b?.window).toEqual({ from: '2022-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' });
    expect(cp3b?.coveredThrough).toBe('2024-12-31T23:59:59Z');
    expect(cp3b?.gaps).toEqual([]);
    const cov = approved(fs).coverage.find((x: { source: string }) => x.source === 'commits');
    expect(cov).toMatchObject({
      source: 'commits',
      status: 'complete',
      from: '2021-12-31',
      to: '2024-12-31',
    });
  });

  it('never joins disjoint intervals as complete across a hiatus, and resolves once the hiatus is backfilled', async () => {
    const fs = createMemoryFs();
    const c = simulatedCollector('commits');
    await run(fs, c, {
      mode: 'backfill',
      range: { from: '2022-01-01T00:00:00Z', to: '2022-12-31T23:59:59Z' },
    });
    const rGap = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2024-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' },
    });
    expect(rGap.exitCode).toBe(2);
    expect(await gapsOf(fs, 'sim-commits:backfill')).toEqual(['hiatus']);
    expect(commitsStatus(fs)).toBe('partial');

    const rFill = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2023-01-01T00:00:00Z', to: '2023-12-31T23:59:59Z' },
    });
    expect(rFill.exitCode).toBe(0);
    const cp = await loadCp(fs);
    expect(cp?.window).toEqual({ from: '2022-01-01T00:00:00Z', to: '2024-12-31T23:59:59Z' });
    expect(cp?.coveredThrough).toBe('2024-12-31T23:59:59Z');
    expect(cp?.gaps).toEqual([]);
    expect(commitsStatus(fs)).toBe('complete');
  });

  it('F02: detects sub-day and 1-day hiatuses after coveredThrough instead of falsely reporting complete', async () => {
    const fs = createMemoryFs();
    const c = simulatedCollector('commits');
    await run(fs, c, {
      mode: 'backfill',
      range: { from: '2023-01-01T00:00:00Z', to: '2023-01-01T23:59:59Z' },
    });
    const rHours = await run(fs, c, {
      mode: 'backfill',
      range: { from: '2023-01-02T03:00:00Z', to: '2023-01-31T23:59:59Z' },
    });
    expect(rHours.exitCode).toBe(2);
    expect(await gapsOf(fs, 'sim-commits:backfill')).toEqual(['hiatus']);
    expect(commitsStatus(fs)).toBe('partial');
  });
});
