import { describe, expect, it } from 'vitest';
import type { MetricValue, PublicDataset } from '@byetevinn/contracts';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { compareIntervals } from '../compare-selection.js';
import { buildComparisonModel } from '../comparison-engine.js';
import { pickComparison } from '../../../features/activity/pick-comparison.js';
import type { UrlFilterState } from '../../../app/providers/AppContext.js';

const mv = (v: number): MetricValue =>
  v === 0 ? { status: 'zero', value: 0 } : { status: 'observed', value: v };

/** Synthetic daily dataset: `days` maps ISO date → commits; absent dates are gaps (never zeros). */
function daily(days: Record<string, number>, ref = '2026-12-01'): PublicDataset {
  const base = structuredClone(syntheticFixtures()['full']!);
  const tpl = base.periods[0]!;
  base.generatedAt = `${ref}T15:00:00Z`;
  base.granularity = { day: 'available', month: 'available', year: 'available' };
  base.periods = Object.entries(days).map(([date, v]) => ({
    ...structuredClone(tpl),
    period: { granularity: 'day' as const, date },
    state: 'complete' as const,
    metrics: { ...structuredClone(tpl.metrics), commitsObserved: mv(v) },
  }));
  return base;
}

const range = (
  start: string,
  n: number,
  f: (i: number) => number | null,
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const v = f(i);
    if (v !== null) out[d] = v;
  }
  return out;
};

const model = (d: PublicDataset, a: [string, string], b: [string, string]) =>
  buildComparisonModel(
    d,
    'commitsObserved',
    compareIntervals(
      d,
      'commitsObserved',
      'day',
      { start: a[0], end: a[1] },
      { start: b[0], end: b[1] },
    ),
  );

describe('comparison engine (#26/#28)', () => {
  it('aligns by relative index, never by absolute label, and keeps gaps as null', () => {
    const d = daily({
      ...range('2026-11-01', 3, (i) => [1, null, 3][i] ?? null),
      ...range('2026-10-01', 3, (i) => [10, 20, 30][i] ?? null),
    });
    const m = model(d, ['2026-11-01', '2026-11-03'], ['2026-10-01', '2026-10-03']);
    expect(m.rows.map((r) => [r.index, r.a?.label ?? null, r.b?.label ?? null])).toEqual([
      [0, '2026-11-01', '2026-10-01'],
      [1, null, '2026-10-02'],
      [2, '2026-11-03', '2026-10-03'],
    ]);
    // gap on side A: no total is fabricated and no zero is invented
    expect(m.outcome.a.total).toBeNull();
    expect(m.summary.totalDelta).toBeNull();
  });

  it('reports real totals, duration warning and per-day averages for different lengths', () => {
    const d = daily({
      ...range('2026-02-01', 28, () => 2),
      ...range('2024-02-01', 29, () => 2),
    });
    const m = model(d, ['2026-02-01', '2026-02-28'], ['2024-02-01', '2024-02-29']);
    expect(m.outcome.result).toMatchObject({ comparable: false, reason: 'duration' });
    expect(m.summary.durationMismatch).toBe(true);
    expect(m.summary.days).toEqual({ a: 28, b: 29 });
    expect(m.summary.totalDelta).toBe(56 - 58);
    expect(m.summary.avg).toMatchObject({ a: 2, b: 2, delta: 0 });
  });

  it('handles zero and negative base without dividing and without hiding the delta', () => {
    const d = daily({ ...range('2026-11-01', 2, () => 4), ...range('2026-10-01', 2, () => 0) });
    const m = model(d, ['2026-11-01', '2026-11-02'], ['2026-10-01', '2026-10-02']);
    expect(m.summary.totalDelta).toBe(8);
    expect(m.summary.totalRatioPercent).toBeNull();
    expect(m.summary.ratioNote).toBe('zero_base');
  });

  it('rows, totals and summary come from the same outcome (parity)', () => {
    const d = daily({
      ...range('2026-11-01', 7, (i) => i + 1),
      ...range('2026-10-01', 7, () => 1),
    });
    const m = model(d, ['2026-11-01', '2026-11-07'], ['2026-10-01', '2026-10-07']);
    const sumA = m.rows.reduce((s, r) => s + (r.a?.value ?? 0), 0);
    const sumB = m.rows.reduce((s, r) => s + (r.b?.value ?? 0), 0);
    expect(sumA).toBe(m.outcome.a.total);
    expect(sumB).toBe(m.outcome.b.total);
    expect(m.summary.totalDelta).toBe(m.outcome.result.delta);
    expect(m.summary.totalRatioPercent).toBeCloseTo(m.outcome.result.ratioPercent!);
  });

  it('uses day granularity (explicitly in the outcome) when the chart is monthly and 30d is requested', () => {
    const d = daily({ ...range('2026-11-02', 30, () => 1), ...range('2026-10-03', 30, () => 2) });
    const f = {
      metric: 'commitsObserved',
      compare: 'periods',
      af: '2026-11-02',
      at: '2026-12-01',
      bf: '2026-10-03',
      bt: '2026-11-01',
    } as UrlFilterState;
    const o = pickComparison(d, f, 'month')!;
    expect(o.granularity).toBe('day');
    expect(o.a.total).toBe(30);
    expect(o.b.total).toBe(60);
  });

  it('never presents a partial or future side as complete', () => {
    const d = daily(range('2026-11-28', 4, () => 1)); // up to 2026-12-01 = reference
    const m = model(d, ['2026-11-30', '2026-12-02'], ['2026-11-28', '2026-11-30']);
    expect(m.outcome.a.coverage).not.toBe('exact');
    expect(m.outcome.a.total).toBeNull();
    expect(m.summary.avg).toBeNull();
  });
});
