import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { runPipeline } from '../pipeline.js';
import { simulatedCollector } from '../../collectors/simulation/simulate.js';
import type { Collector } from '../../collectors/types.js';
import { T0, SRC, cfg, approved, allEvents } from '../../../tests/helpers/pipeline-testkit.js';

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

describe('language refresh policy (6 h)', () => {
  const provider = (counter: { n: number }) => async () => {
    counter.n++;
    return {
      items: [
        { basis: 'repository-bytes' as const, language: 'TypeScript' as const, percent: 100 },
      ],
      coverage: {
        source: 'languages' as const,
        status: 'complete' as const,
        from: '2026-03-10',
        to: '2026-03-10',
      },
    };
  };
  it('refreshes at most every six hours, independently of how often sync runs', async () => {
    const fs = createMemoryFs();
    const c = { n: 0 };
    const at = (h: number) => ({ now: () => T0 + h * 3_600_000, languagesProvider: provider(c) });
    await runPipeline(cfg(fs, at(0)));
    await runPipeline(cfg(fs, at(1)));
    await runPipeline(cfg(fs, at(5.9)));
    expect(c.n).toBe(1);
    await runPipeline(cfg(fs, at(6.1)));
    expect(c.n).toBe(2);
    expect(approved(fs).languages).toEqual([
      { basis: 'repository-bytes', language: 'TypeScript', percent: 100 },
    ]);
  });
  it('a failing provider leaves languages unavailable without failing the run', async () => {
    const fs = createMemoryFs();
    const r = await runPipeline(
      cfg(fs, {
        languagesProvider: async () => {
          throw new Error('x');
        },
      }),
    );
    expect(r.exitCode).not.toBe(3);
    expect(approved(fs).languages).toEqual([]);
  });
});

describe('F25: daily granularity policy', () => {
  const daily = (over = {}) => cfg(createMemoryFs(), { dailyGranularity: true, ...over });
  const run = async (over = {}) => {
    const c = daily(over);
    await runPipeline(c);
    return approved(c.fs as ReturnType<typeof createMemoryFs>);
  };
  it('is unavailable when not requested and not-authorized when requested for non-public origin', async () => {
    const off = await run({ dailyGranularity: false });
    expect(off.granularity.day).toBe('unavailable');
    expect(
      off.periods.some((p: { period: { granularity: string } }) => p.period.granularity === 'day'),
    ).toBe(false);
    const priv = await run({ publicOrigin: false });
    expect(priv.granularity.day).toBe('not-authorized');
    expect(
      priv.periods.some((p: { period: { granularity: string } }) => p.period.granularity === 'day'),
    ).toBe(false);
  });
  it('publishes daily cells only for proven public origin, with small counts left visible', async () => {
    const d = await run({ publicOrigin: true, synthetic: true });
    expect(d.granularity.day).toBe('available');
    const days = d.periods.filter(
      (p: { period: { granularity: string } }) => p.period.granularity === 'day',
    );
    expect(days.length).toBeGreaterThan(20);
    // Small counts are not suppressed in public origin, and no suppression is invented.
    const small = days
      .flatMap((p: { metrics: Record<string, { status: string; value: number | null }> }) =>
        Object.values(p.metrics),
      )
      .filter(
        (v: { status: string; value: number | null }) =>
          v.status === 'observed' && (v.value ?? 99) < 5,
      );
    expect(small.length).toBeGreaterThan(0);
    expect(d.dataScope).toBe('synthetic');
  });
});

describe('Bounded source concurrency and phase timings', () => {
  it('matches sequential output across multiple sources and records phases', async () => {
    const sources = ['repo:1', 'repo:2', 'repo:3', 'repo:4', 'repo:5'].map((id) => ({
      id,
      kinds: ['commits', 'prs', 'issues', 'reviews'] as const,
    }));
    const allow = {
      collect: new Set(sources.map((s) => s.id)),
      disclose: new Set(sources.map((s) => s.id)),
    };
    const fsSeq = createMemoryFs();
    const fsPar = createMemoryFs();
    const seq = await runPipeline(cfg(fsSeq, { sources, authorization: allow, concurrency: 1 }));
    const par = await runPipeline(cfg(fsPar, { sources, authorization: allow, concurrency: 4 }));
    expect(par.exitCode).toBe(seq.exitCode);
    expect(par.changes).toEqual(seq.changes);
    expect(par.coverage).toEqual(seq.coverage);
    expect(par.byCollector).toEqual(seq.byCollector);
    expect(par.phases).toBeDefined();
    expect(par.phases!.collectorsMs).toBeGreaterThanOrEqual(0);
    expect(par.phases!.stateLoadMs).toBeGreaterThanOrEqual(0);
    expect(par.phases!.languagesMs).toBeGreaterThanOrEqual(0);
    expect(par.phases!.publishMs).toBeGreaterThanOrEqual(0);
  });

  it('treats pausedByBudget with unchanged cursor as partial (resumable), not no-progress failure', async () => {
    const fs = createMemoryFs();
    const one = {
      sources: [{ id: 'repo:1', kinds: ['commits'] as const }],
      authorization: { collect: new Set(['repo:1']), disclose: new Set(['repo:1']) },
    };
    let calls = 0;
    const pausable = {
      name: 'pausable',
      kind: 'commits' as const,
      kinds: ['commit.authored' as const],
      async collect(req: { cursor: string | null }) {
        calls++;
        if (calls === 1) {
          return { events: [], remove: [], gaps: [], cursor: 'slice-1', pausedByBudget: true };
        }
        if (calls === 2) {
          expect(req.cursor).toBe('slice-1');
          return { events: [], remove: [], gaps: [], cursor: 'slice-1', pausedByBudget: true };
        }
        expect(req.cursor).toBe('slice-1');
        return { events: [], remove: [], gaps: [], cursor: null };
      },
    };
    const r1 = await runPipeline(cfg(fs, { ...one, collectors: [pausable] }));
    expect(r1.exitCode).toBe(2);
    expect(r1.codes).toEqual(['budget-exhausted']);
    const r2 = await runPipeline(cfg(fs, { ...one, collectors: [pausable] }));
    expect(r2.exitCode).toBe(2);
    expect(r2.codes).toEqual(['budget-exhausted']);
    const r3 = await runPipeline(cfg(fs, { ...one, collectors: [pausable] }));
    expect(r3.exitCode).toBe(0);
  });
});
