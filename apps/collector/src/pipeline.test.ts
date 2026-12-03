import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore, type StateFs } from '@byetevinn/storage';
import { runPipeline, type PipelineConfig } from './pipeline.js';
import { simulatedCollector } from './simulate.js';
import type { CollectRequest, CollectResult, Collector } from './types.js';

const T0 = Date.parse('2026-03-10T15:00:00Z');
const SRC = [
  { id: 'sim:1', kinds: ['commits', 'prs'] as const },
  { id: 'sim:2', kinds: ['commits', 'prs'] as const },
];
const ids = (xs: Array<{ id: string }>) => new Set(xs.map((s) => s.id));

const cfg = (fs: StateFs, over: Partial<PipelineConfig> = {}): PipelineConfig => ({
  mode: 'sync',
  fs,
  now: () => T0,
  owner: 'test',
  methodologyVersion: 'm1',
  collectors: [simulatedCollector('commits'), simulatedCollector('prs')],
  sources: SRC,
  authorization: { collect: ids(SRC), disclose: ids(SRC) },
  authorized: true,
  synthetic: true,
  budget: 500,
  dryRun: false,
  initialDays: 20,
  ...over,
});
const snapshot = (fs: ReturnType<typeof createMemoryFs>): string =>
  JSON.stringify([...fs.files.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
const approved = (fs: ReturnType<typeof createMemoryFs>): any =>
  JSON.parse(fs.files.get('published/approved.json') ?? 'null');
async function allEvents(fs: StateFs): Promise<string[]> {
  const s = await openStore(fs, {
    owner: 'read',
    methodologyVersion: 'm1',
    now: () => T0 + 10 ** 9,
  });
  const ev = (await s.loadEvents()).map((e) => e.id);
  await s.close();
  return ev.sort();
}

describe('sync pipeline', () => {
  it('collects, persists, publishes and is idempotent on re-run', async () => {
    const fs = createMemoryFs();
    const first = await runPipeline(cfg(fs));
    expect(first.exitCode).toBe(0);
    expect(first.changes.added).toBeGreaterThan(20);
    expect(first.publish).toMatchObject({ written: true });
    expect(approved(fs).synthetic).toBe(true);
    const second = await runPipeline(cfg(fs));
    expect(second.changes).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(second.publish).toMatchObject({ change: 'none', written: false });
  });

  it('is interrupted by the budget and resumes without loss or duplication', async () => {
    const reference = createMemoryFs();
    await runPipeline(cfg(reference));
    const fs = createMemoryFs();
    const partial = await runPipeline(cfg(fs, { budget: 1 }));
    expect(partial.exitCode).toBe(2);
    expect(partial.codes).toContain('budget-exhausted');
    const resumed = await runPipeline(cfg(fs));
    expect(resumed.exitCode).toBe(0);
    expect(await allEvents(fs)).toEqual(await allEvents(reference));
  });

  it('a failing collector leaves the checkpoint behind and the next run recovers', async () => {
    const flaky = (fail: { on: boolean }): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r: CollectRequest): Promise<CollectResult> {
          if (fail.on)
            throw Object.assign(new Error('secret upstream detail ghp_' + 'a'.repeat(36)), {
              kind: 'rate-limited',
            });
          return inner.collect(r);
        },
      };
    };
    const fail = { on: true };
    const fs = createMemoryFs();
    const bad = await runPipeline(cfg(fs, { collectors: [flaky(fail)] }));
    expect(bad.exitCode).toBe(2);
    expect(bad.codes).toEqual(['rate-limited']);
    expect(JSON.stringify(bad)).not.toContain('ghp_');
    fail.on = false;
    const good = await runPipeline(cfg(fs, { collectors: [flaky(fail)] }));
    expect(good.exitCode).toBe(0);
    const ref = createMemoryFs();
    await runPipeline(cfg(ref, { collectors: [simulatedCollector('commits')] }));
    expect(await allEvents(fs)).toEqual(await allEvents(ref));
  });

  it('a failure mid-window keeps the already committed pages and resumes from them', async () => {
    const calls: Array<string | null> = [];
    const flaky = (failAt: number): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r: CollectRequest): Promise<CollectResult> {
          calls.push(r.cursor);
          if (calls.length === failAt) throw new Error('boom');
          return inner.collect(r);
        },
      };
    };
    const one = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
    };
    const fs = createMemoryFs();
    const bad = await runPipeline(cfg(fs, { ...one, collectors: [flaky(2)], initialDays: 900 }));
    expect(bad.exitCode).toBe(2);
    const stored = (await allEvents(fs)).length;
    expect(stored).toBe(100); // page 1 survived the crash of page 2
    calls.length = 0;
    await runPipeline(cfg(fs, { ...one, collectors: [flaky(-1)], initialDays: 900 }));
    expect(calls[0]).not.toBeNull(); // resumed from the saved position, not from the start
  });

  it('dry-run changes nothing in the state', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const before = snapshot(fs);
    const dry = await runPipeline(cfg(fs, { dryRun: true, now: () => T0 + 3 * 86_400_000 }));
    expect(dry.dryRun).toBe(true);
    expect(dry.changes.added).toBeGreaterThan(0);
    expect(snapshot(fs)).toBe(before);
    const empty = createMemoryFs();
    await runPipeline(cfg(empty, { dryRun: true }));
    expect(empty.files.size).toBe(0);
  });

  it('incremental dataset equals a full rebuild', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const later = (d: number) => ({ now: () => T0 + d * 86_400_000 });
    await runPipeline(cfg(fs, later(2)));
    const r = await runPipeline(cfg(fs, later(5)));
    expect(r.stateRebuilt).toBe(false);
    const incremental = approved(fs);
    fs.files.delete('indexes/day-state.json');
    fs.files.delete('published/hashes.json');
    const rebuilt = await runPipeline(cfg(fs, later(5)));
    expect(rebuilt.stateRebuilt).toBe(true);
    expect(approved(fs).periods).toEqual(incremental.periods);
    expect(approved(fs).records).toEqual(incremental.records);
  });

  it('rejects a second concurrent writer', async () => {
    const fs = createMemoryFs();
    const holder = await openStore(fs, {
      owner: 'holder',
      methodologyVersion: 'm1',
      now: () => T0,
    });
    const r = await runPipeline(cfg(fs));
    expect(r.exitCode).toBe(3);
    expect(r.blocked).toBe('state-locked');
    await holder.close();
  });
});

describe('enrichment is never erased by a poorer re-observation', () => {
  const code = { rawAdded: 9, rawRemoved: 1, adjAdded: 9, adjRemoved: 1 };
  const commitEvent = (withCode: boolean) => ({
    id: 'commit.authored:global:abc',
    kind: 'commit.authored' as const,
    occurredAt: '2026-03-09T15:00:00Z',
    updatedAt: '2026-03-09T15:00:00Z',
    sourceId: 'sim:1',
    ...(withCode && { code }),
  });
  const once = (withCode: boolean): Collector => ({
    ...simulatedCollector('commits'),
    collect: async () => ({
      events: [commitEvent(withCode)],
      remove: [],
      cursor: null,
      gaps: withCode ? [] : [{ from: 'a', to: 'b', reason: 'code-stats-budget' }],
    }),
  });
  it('keeps stored line statistics when the same commit is re-collected without them', async () => {
    const one = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
    };
    const fs = createMemoryFs();
    await runPipeline(cfg(fs, { ...one, collectors: [once(true)] }));
    await runPipeline(cfg(fs, { ...one, collectors: [once(false)], now: () => T0 + 3_600_000 }));
    await runPipeline(
      cfg(fs, {
        ...one,
        collectors: [once(false)],
        mode: 'reconcile',
        reconcileDays: 20,
        now: () => T0 + 7_200_000,
      }),
    );
    const s = await openStore(fs, {
      owner: 'r',
      methodologyVersion: 'm1',
      now: () => T0 + 10 ** 9,
    });
    const stored = await s.loadEvents();
    await s.close();
    expect(stored.find((e) => e.id.endsWith(':abc'))?.['code']).toEqual(code);
  });
});

describe('authorization and privacy', () => {
  it('collection-only sources never influence the public dataset', async () => {
    const only1 = { collect: ids(SRC), disclose: new Set(['sim:1']) };
    const a = createMemoryFs();
    await runPipeline(cfg(a, { authorization: only1 }));
    const b = createMemoryFs();
    await runPipeline(
      cfg(b, {
        sources: [SRC[0]!],
        authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
      }),
    );
    expect(approved(a).periods).toEqual(approved(b).periods);
    expect((await allEvents(a)).some((id) => id.includes('sim:2'))).toBe(true);
    expect(approved(a).coverage.find((c: any) => c.source === 'commits').status).toBe('complete');
  });

  it('does not collect a source that is not authorized for collection', async () => {
    const fs = createMemoryFs();
    await runPipeline(
      cfg(fs, { authorization: { collect: new Set(['sim:1']), disclose: ids(SRC) } }),
    );
    expect((await allEvents(fs)).some((id) => id.includes('sim:2'))).toBe(false);
    expect(approved(fs).coverage.find((c: any) => c.source === 'commits').status).toBe('partial'); // sim:2 expected but absent
  });

  it('blocks without maintainer authorization or collectors, without touching state', async () => {
    const fs = createMemoryFs();
    expect((await runPipeline(cfg(fs, { authorized: false }))).blocked).toBe(
      'disclosure-not-authorized',
    );
    expect((await runPipeline(cfg(fs, { collectors: [] }))).blocked).toBe('no-collectors');
    expect(fs.files.size).toBe(0);
  });

  it('leaks no canary into the dataset, report or state outside private storage', async () => {
    const canary = 'acme-internal-billing-repo';
    const src = [{ id: canary, kinds: ['commits', 'prs'] as const }];
    const fs = createMemoryFs();
    const r = await runPipeline(
      cfg(fs, { sources: src, authorization: { collect: ids(src), disclose: ids(src) } }),
    );
    expect(JSON.stringify(r)).not.toContain(canary);
    expect(JSON.stringify(approved(fs))).not.toContain(canary);
    for (const p of ['published/approved.json', 'published/hashes.json'])
      expect(fs.files.get(p) ?? '').not.toContain(canary);
  });

  it('invalidates the previous result when the authorization changes', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const r = await runPipeline(
      cfg(fs, { authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) } }),
    );
    expect(r.publish?.change).toBe('authorization');
    expect(r.stateRebuilt).toBe(true);
  });
});

describe('backfill', () => {
  const range = { from: '2025-10-01T00:00:00Z', to: '2026-03-01T23:59:59Z' };
  it('resumes without re-collecting finished windows and matches a single run', async () => {
    const calls: string[] = [];
    const counting = (): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r) {
          calls.push(`${r.sourceId}|${r.window.from}`);
          return inner.collect(r);
        },
      };
    };
    const one = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
      collectors: [counting()],
    };
    const fs = createMemoryFs();
    const first = await runPipeline(cfg(fs, { ...one, mode: 'backfill', range, budget: 2 }));
    expect(first.exitCode).toBe(2);
    const done = calls.length;
    let guard = 0;
    while (
      (await runPipeline(cfg(fs, { ...one, mode: 'backfill', range, budget: 2 }))).exitCode === 2 &&
      guard++ < 20
    );
    const windows = new Set(calls);
    expect(windows.size).toBe(6); // Oct..Mar: every monthly window fetched
    expect(calls.length).toBeLessThan(done + 14); // no window processed from scratch again
    const ref = createMemoryFs();
    await runPipeline(
      cfg(ref, { ...one, collectors: [simulatedCollector('commits')], mode: 'backfill', range }),
    );
    expect(await allEvents(fs)).toEqual(await allEvents(ref));
    const rerun = await runPipeline(cfg(fs, { ...one, mode: 'backfill', range }));
    expect(rerun.changes).toEqual({ added: 0, updated: 0, removed: 0 });
  });

  it('never reports a backfill with gaps as complete', async () => {
    const gappy = (): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r) {
          const res = await inner.collect(r);
          return r.window.from.startsWith('2025-12')
            ? { ...res, gaps: [{ from: '2025-12-01', to: '2025-12-31', reason: 'truncated' }] }
            : res;
        },
      };
    };
    const fs = createMemoryFs();
    const r = await runPipeline(
      cfg(fs, {
        sources: [SRC[0]!],
        authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
        collectors: [gappy()],
        mode: 'backfill',
        range,
      }),
    );
    expect(r.exitCode).toBe(2);
    expect(r.gaps).toBe(1);
    expect(approved(fs).coverage.find((c: any) => c.source === 'commits').status).toBe('partial');
  });
});

describe('reconcile', () => {
  const mutable = (state: { drop: Set<string>; extra: any[]; touch: Set<string> }): Collector => {
    const inner = simulatedCollector('commits');
    return {
      ...inner,
      async collect(r) {
        const res = await inner.collect(r);
        const events = res.events
          .filter((e) => !state.drop.has(e.id))
          .map((e) =>
            state.touch.has(e.id)
              ? {
                  ...e,
                  updatedAt: '2026-03-10T14:00:00Z',
                  code: { rawAdded: 7, rawRemoved: 1, adjAdded: 7, adjRemoved: 1 },
                }
              : e,
          );
        return { ...res, events: [...events, ...(res.cursor === null ? state.extra : [])] };
      },
    };
  };
  it('adds late events, updates changed ones and removes events that vanished upstream', async () => {
    const state = { drop: new Set<string>(), extra: [] as any[], touch: new Set<string>() };
    const fs = createMemoryFs();
    const base = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
      collectors: [mutable(state)],
    };
    await runPipeline(cfg(fs, base));
    const ids0 = await allEvents(fs);
    state.drop.add(ids0[0]!);
    state.touch.add(ids0[1]!);
    state.extra.push({
      id: 'commit.authored:sim:1:late',
      kind: 'commit.authored',
      occurredAt: '2026-03-05T12:00:00Z',
      updatedAt: '2026-03-10T14:30:00Z',
      sourceId: 'sim:1',
    });
    const r = await runPipeline(cfg(fs, { ...base, mode: 'reconcile', reconcileDays: 20 }));
    expect(r.reconcile).toMatchObject({ late: 1, changed: 1, removed: 1 });
    const ids1 = await allEvents(fs);
    expect(ids1).not.toContain(ids0[0]);
    expect(ids1).toContain('commit.authored:sim:1:late');
    const again = await runPipeline(cfg(fs, { ...base, mode: 'reconcile', reconcileDays: 20 }));
    expect(again.reconcile).toMatchObject({ late: 0, changed: 0, removed: 0 });
  });
  it('does not remove anything when the enumeration was incomplete', async () => {
    const fs = createMemoryFs();
    const base = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
    };
    await runPipeline(cfg(fs, { ...base, collectors: [simulatedCollector('commits')] }));
    const before = await allEvents(fs);
    const empty: Collector = {
      ...simulatedCollector('commits'),
      collect: async () => ({
        events: [],
        remove: [],
        cursor: null,
        gaps: [{ from: 'a', to: 'b', reason: 'x' }],
      }),
    };
    const r = await runPipeline(
      cfg(fs, { ...base, collectors: [empty], mode: 'reconcile', reconcileDays: 20 }),
    );
    expect(r.reconcile?.removed).toBe(0);
    expect(r.reconcile?.skippedRemoval).toBeGreaterThan(0);
    expect(await allEvents(fs)).toEqual(before);
  });
});
