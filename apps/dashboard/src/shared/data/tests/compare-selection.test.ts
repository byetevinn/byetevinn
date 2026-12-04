import { describe, expect, it } from 'vitest';
import type { MetricValue, PublicDataset } from '@byetevinn/contracts';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { compareIntervals, compareYears } from '../compare-selection.js';

const mv = (
  status: 'observed' | 'zero' | 'suppressed' | 'unavailable',
  value: number,
): MetricValue =>
  status === 'observed'
    ? { status, value }
    : status === 'zero'
      ? { status, value: 0 }
      : { status, value: null };

function multiYearDataset(): PublicDataset {
  const base = structuredClone(syntheticFixtures()['full']!);
  const tpl = base.periods[0]!;
  const mTpl = base.periods.find((p) => p.period.granularity === 'month') ?? tpl;
  const mkYear = (
    year: number,
    commits: number,
    state: 'complete' | 'partial' | 'future' = 'complete',
    status: 'observed' | 'zero' | 'suppressed' | 'unavailable' = 'observed',
  ) => ({
    ...structuredClone(tpl),
    period: { granularity: 'year' as const, year },
    state,
    metrics: {
      ...structuredClone(tpl.metrics),
      commitsObserved: mv(status, commits),
      mergeRate: { status: 'observed' as const, value: year === 2023 ? 0.8 : 0.7 },
    },
  });
  const mkMonth = (
    month: string,
    commits: number,
    state: 'complete' | 'partial' | 'future' = 'complete',
    status: 'observed' | 'zero' | 'suppressed' = 'observed',
  ) => ({
    ...structuredClone(mTpl),
    period: { granularity: 'month' as const, month },
    state,
    metrics: {
      ...structuredClone(mTpl.metrics),
      commitsObserved: mv(status, commits),
      mergeRate: { status: 'observed' as const, value: 0.75 },
    },
  });
  base.periods = [
    mkYear(2022, 100),
    mkYear(2023, 150),
    mkYear(2024, 200), // leap year (366 days)
    mkYear(2025, 0, 'complete', 'zero'),
    mkYear(2026, 40, 'partial'),
    mkYear(2027, 0, 'future'),
    mkYear(2021, 0, 'complete', 'suppressed'),
    mkMonth('2023-01', 10),
    mkMonth('2023-02', 20), // 28 days
    mkMonth('2023-03', 30),
    mkMonth('2024-02', 25), // 29 days (leap year)
    mkMonth('2025-01', 40),
    mkMonth('2025-02', 0, 'complete', 'zero'),
    mkMonth('2025-03', 50),
    mkMonth('2025-04', 12, 'partial'),
    mkMonth('2025-05', 0, 'complete', 'suppressed'),
    mkMonth('2025-06', 0, 'future'),
  ];
  return base;
}

describe('compare-selection (F35)', () => {
  it('compares two complete non-leap years and handles zero baseline without dividing by zero', () => {
    const d = multiYearDataset();
    const res = compareYears(d, 'commitsObserved', '2023', '2022');
    expect(res.result.comparable).toBe(true);
    expect(res.result.delta).toBe(50);
    expect(res.result.ratioPercent).toBeCloseTo(50);
    expect(res.a.total).toBe(150);
    expect(res.b.total).toBe(100);

    const zeroBase = compareYears(d, 'commitsObserved', '2023', '2025');
    expect(zeroBase.result.comparable).toBe(true);
    expect(zeroBase.result.delta).toBe(150);
    expect(zeroBase.result.ratioPercent).toBeNull();
  });

  it('rejects incompatible leap-year, partial, suppressed, future or missing year comparisons', () => {
    const d = multiYearDataset();
    expect(compareYears(d, 'commitsObserved', '2024', '2023').result).toMatchObject({
      comparable: false,
      reason: 'duration',
    });
    expect(compareYears(d, 'commitsObserved', '2026', '2023').result).toMatchObject({
      comparable: false,
      reason: 'incomplete',
    });
    expect(compareYears(d, 'commitsObserved', '2021', '2023').result).toMatchObject({
      comparable: false,
      reason: 'unavailable',
    });
    expect(compareYears(d, 'commitsObserved', '2027', '2023').result).toMatchObject({
      comparable: false,
      reason: 'incomplete',
    });
    expect(compareYears(d, 'commitsObserved', '2020', '2023').result).toMatchObject({
      comparable: false,
      reason: 'missing',
    });
  });

  it('compares two arbitrary intervals of equal duration with exact coverage', () => {
    const d = multiYearDataset();
    const res = compareIntervals(
      d,
      'commitsObserved',
      'month',
      { start: '2025-01-01', end: '2025-03-31' },
      { start: '2023-01-01', end: '2023-03-31' },
    );
    expect(res.result.comparable).toBe(true);
    expect(res.a.total).toBe(90); // 40 + 0 + 50
    expect(res.b.total).toBe(60); // 10 + 20 + 30
    expect(res.result.delta).toBe(30);
    expect(res.result.ratioPercent).toBeCloseTo(50);
  });

  it('rejects impossible dates, leap-feb mismatch, gaps/partial/suppressed coverage and non-additive metrics', () => {
    const d = multiYearDataset();
    expect(
      compareIntervals(
        d,
        'commitsObserved',
        'month',
        { start: '2025-02-29', end: '2025-03-31' },
        { start: '2023-02-01', end: '2023-03-31' },
      ).result.reason,
    ).toBe('invalid_dates');

    expect(
      compareIntervals(
        d,
        'commitsObserved',
        'month',
        { start: '2024-02-01', end: '2024-02-29' },
        { start: '2023-02-01', end: '2023-02-28' },
      ).result.reason,
    ).toBe('duration');

    expect(
      compareIntervals(
        d,
        'commitsObserved',
        'month',
        { start: '2025-04-01', end: '2025-04-30' },
        { start: '2025-01-01', end: '2025-01-31' },
      ).result.reason,
    ).toBe('unavailable');

    expect(
      compareIntervals(
        d,
        'commitsObserved',
        'month',
        { start: '2025-07-01', end: '2025-07-31' },
        { start: '2025-01-01', end: '2025-01-31' },
      ).result.reason,
    ).toBe('coverage');

    expect(
      compareIntervals(
        d,
        'commitsObserved',
        'month',
        { start: '2025-05-01', end: '2025-05-31' },
        { start: '2025-01-01', end: '2025-01-31' },
      ).result.reason,
    ).toBe('unavailable');

    expect(
      compareIntervals(
        d,
        'mergeRate',
        'month',
        { start: '2025-01-01', end: '2025-01-31' },
        { start: '2023-01-01', end: '2023-01-31' },
      ).result.reason,
    ).toBe('not_additive');
  });

  it('rejects partial or full future intervals instead of clamping and treating them as exact coverage', () => {
    const base = structuredClone(syntheticFixtures()['full']!);
    const dTpl = base.periods[0]!;
    base.generatedAt = '2026-02-05T15:00:00Z';
    base.granularity = { day: 'available', month: 'available', year: 'available' };
    const mkDay = (date: string, commits: number) => ({
      ...structuredClone(dTpl),
      period: { granularity: 'day' as const, date },
      state: 'complete' as const,
      metrics: { ...structuredClone(dTpl.metrics), commitsObserved: mv('observed', commits) },
    });
    base.periods = [mkDay('2026-02-02', 10), mkDay('2026-02-03', 10), mkDay('2026-02-05', 10)];

    // Auditor reproduction: 05–06/02 (clamped to 05/02) vs 02–03/02 must NOT be comparable
    const partialFuture = compareIntervals(
      base,
      'commitsObserved',
      'day',
      { start: '2026-02-05', end: '2026-02-06' },
      { start: '2026-02-02', end: '2026-02-03' },
    );
    expect(partialFuture.result).toMatchObject({ comparable: false, reason: 'coverage' });
    expect(partialFuture.a.coverage).toBe('partial');
    expect(partialFuture.a.total).toBeNull();

    const fullFuture = compareIntervals(
      base,
      'commitsObserved',
      'day',
      { start: '2026-02-06', end: '2026-02-07' },
      { start: '2026-02-02', end: '2026-02-03' },
    );
    expect(fullFuture.result).toMatchObject({ comparable: false, reason: 'coverage' });
    expect(fullFuture.a.coverage).toBe('none');
    expect(fullFuture.a.total).toBeNull();
  });
});
