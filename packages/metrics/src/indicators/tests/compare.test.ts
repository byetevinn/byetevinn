import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import type { PublicDataset } from '@byetevinn/contracts';
import { comparePeriods, sumDays } from '../../index.js';

const fx = syntheticFixtures();
const obs = (value: number) => ({ status: 'observed' as const, value });
const month = (
  m: string,
  v: PublicDataset['periods'][number]['metrics'][keyof PublicDataset['periods'][number]['metrics']],
  state: 'complete' | 'partial' = 'complete',
) => ({
  period: { granularity: 'month' as const, month: m },
  state,
  metrics: { prsCreated: v },
});
const ds = (...periods: PublicDataset['periods']): PublicDataset => ({
  ...structuredClone(fx['full']!),
  periods,
});

describe('#18 comparisons', () => {
  it('compares two complete months of the same duration', () => {
    const d = ds(month('2025-09', obs(10)), month('2025-10', obs(15)));
    expect(
      (comparePeriods(d, 'prsCreated', 'month:2025-10', 'month:2025-09') as { reason?: string })
        .reason,
    ).toBe('different-duration');
    const same = ds(month('2025-10', obs(10)), month('2025-12', obs(15)));
    expect(comparePeriods(same, 'prsCreated', 'month:2025-12', 'month:2025-10')).toEqual({
      kind: 'comparable',
      delta: 5,
      ratio: 0.5,
      durationDays: 31,
    });
  });
  it('different durations, partial, unavailable, suppressed and future periods are incomparable with a reason', () => {
    const d = ds(
      month('2025-09', obs(10)),
      month('2025-10', obs(15)),
      month('2025-11', obs(3), 'partial'),
      month('2025-08', { status: 'unavailable', value: null }),
      month('2025-07', { status: 'suppressed', value: null }),
    );
    const why = (a: string, b: string) =>
      (comparePeriods(d, 'prsCreated', a, b) as { reason?: string }).reason;
    expect(why('month:2025-10', 'month:2025-09')).toBe('different-duration'); // 31 vs 30 days
    expect(why('month:2025-11', 'month:2025-10')).toBe('partial-period');
    expect(why('month:2025-10', 'month:2025-08')).toBe('not-observed');
    expect(why('month:2025-10', 'month:2025-07')).toBe('not-observed');
    expect(why('month:2025-10', 'month:2024-10')).toBe('missing-period');
  });
  it('never divides by zero and never invents a ratio', () => {
    const d = ds(month('2025-05', obs(7)), month('2025-07', { status: 'zero', value: 0 }));
    const c = comparePeriods(d, 'prsCreated', 'month:2025-07', 'month:2025-05');
    expect(c).toMatchObject({ kind: 'comparable', delta: -7, ratio: -1 });
    const z = comparePeriods(
      ds(month('2025-05', { status: 'zero', value: 0 }), month('2025-07', obs(4))),
      'prsCreated',
      'month:2025-07',
      'month:2025-05',
    );
    expect(z).toMatchObject({ kind: 'comparable', delta: 4, ratio: null });
  });
});

describe('F25: custom ranges only from authorized daily cells', () => {
  it('sums a fully observed range and refuses anything else', () => {
    const d = fx['dailyAuthorized']!;
    expect(sumDays(d, 'commitsObserved', '2026-01-20', '2026-01-22', 'count')).toEqual({
      status: 'ok',
      value: 19,
      days: 3,
    });
    expect(sumDays(d, 'commitsObserved', '2026-01-20', '2026-01-23', 'count')).toMatchObject({
      status: 'unavailable',
      reason: 'missing-days',
    });
    expect(sumDays(d, 'commitsObserved', '2026-01-22', '2026-01-20', 'count')).toMatchObject({
      reason: 'inverted',
    });
    expect(sumDays(d, 'avgPrsPerWeek', '2026-01-20', '2026-01-22', 'decimal')).toMatchObject({
      reason: 'not-additive',
    });
  });
  it('suppressed, unavailable or partially available days never become zero or a difference', () => {
    expect(
      sumDays(fx['calendarPartial']!, 'commitsObserved', '2026-01-20', '2026-01-22', 'count'),
    ).toMatchObject({ status: 'unavailable', reason: 'not-observed' });
    expect(
      sumDays(fx['dailySuppressed']!, 'commitsObserved', '2026-01-20', '2026-01-22', 'count'),
    ).toMatchObject({ reason: 'granularity' });
    expect(
      sumDays(fx['dailyUnavailable']!, 'commitsObserved', '2026-01-20', '2026-01-22', 'count'),
    ).toMatchObject({ reason: 'granularity' });
    expect(
      sumDays(fx['full']!, 'commitsObserved', '2026-01-20', '2026-01-22', 'count'),
    ).toMatchObject({ reason: 'granularity' });
  });
});
