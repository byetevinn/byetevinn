import { describe, expect, it } from 'vitest';
import type { MetricValue } from '@byetevinn/contracts';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';
import { kpiComparison, resolveOverviewPeriod } from '../overview-period.js';

describe('overview-period extended presets and custom ranges', () => {
  it('resolves rolling 30d, 365d, this-month, this-year, prev-year and history', () => {
    const dataset = visualPreviewDataset();
    expect(resolveOverviewPeriod(dataset, '30d').row).toBeDefined();
    expect(resolveOverviewPeriod(dataset, '365d').row).toBeDefined();
    expect(resolveOverviewPeriod(dataset, 'history').row).toBeDefined();
    expect(resolveOverviewPeriod(dataset, 'this-month').row?.period.granularity).toBe('month');
    expect(resolveOverviewPeriod(dataset, 'this-year').row?.period.granularity).toBe('year');
    expect(resolveOverviewPeriod(dataset, 'prev-year').row?.period.granularity).toBe('year');
  });

  it('aggregates complete non-overlapping cells for custom ranges without summing non-additive metrics', () => {
    const dataset = visualPreviewDataset();
    const custom = resolveOverviewPeriod(dataset, 'custom:2025-01-01..2025-03-31');
    expect(custom.interval).toEqual({ start: '2025-01-01', end: '2025-03-31' });
    expect(custom.previousKey).toBeNull();
    expect(custom.row).toBeDefined();
    // Additive count metric is aggregated
    expect(custom.row?.metrics.commitsObserved?.value).not.toBeNull();
    // Derived averages are computed from exact aggregated sums
    expect(custom.row?.metrics.avgPrsPerWeek?.status).toBe('observed');
    // Without full daily coverage or cohortMerged, streaks, mergeRate and medians stay unavailable
    expect(custom.row?.metrics.mergeRate).toEqual({ value: null, status: 'unavailable' });
    expect(custom.row?.metrics.longestStreak).toEqual({ value: null, status: 'unavailable' });
    expect(custom.row?.metrics.medianPrCycleSeconds).toEqual({
      value: null,
      status: 'unavailable',
    });
    expect(kpiComparison(dataset, 'commitsObserved', custom)).toBeNull();
  });

  it('computes exact 5d/7d custom ranges, 0/1 values, streaks, averages and cohort mergeRate with daily cells', () => {
    const base = visualPreviewDataset();
    const dayTpl = base.periods.find((p) => p.period.granularity === 'day')!;
    const mv = (value: number, state: 'complete' | 'partial'): MetricValue =>
      state === 'partial'
        ? { status: 'partial', value }
        : value === 0
          ? { status: 'zero', value: 0 }
          : { status: 'observed', value };
    const mkDay = (
      date: string,
      commits: number,
      prsCreated: number,
      cohortMerged: number,
      state: 'complete' | 'partial' = 'complete',
    ) => ({
      period: { granularity: 'day' as const, date },
      state,
      cohortMerged,
      metrics: {
        ...dayTpl.metrics,
        commitsObserved: mv(commits, state),
        activeDays: mv(commits > 0 ? 1 : 0, state),
        prsCreated: mv(prsCreated, state),
        officialContributions: mv(commits, state),
      },
    });
    const days = [
      mkDay('2026-12-01', 1, 2, 2),
      mkDay('2026-12-02', 0, 1, 1),
      mkDay('2026-12-03', 3, 1, 1),
      mkDay('2026-12-04', 2, 1, 0),
      mkDay('2026-12-05', 1, 1, 1),
      mkDay('2026-12-06', 0, 0, 0),
      mkDay('2026-12-07', 2, 0, 0, 'partial'),
    ];
    const d = {
      ...base,
      generatedAt: '2026-12-07T15:00:00Z',
      granularity: {
        day: 'available' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
      periods: [
        ...days,
        {
          period: { granularity: 'rolling' as const, days: 7 as const, asOf: '2026-12-07' },
          state: 'partial' as const,
          cohortMerged: 5,
          metrics: {
            ...dayTpl.metrics,
            commitsObserved: { status: 'partial' as const, value: 9 },
            activeDays: { status: 'partial' as const, value: 5 },
            currentStreak: { status: 'partial' as const, value: 1 },
            longestStreak: { status: 'partial' as const, value: 3 },
            prsCreated: { status: 'partial' as const, value: 6 },
            mergeRate: { status: 'partial' as const, value: 83.3 },
          },
        },
      ],
    };

    const fiveDays = resolveOverviewPeriod(d, 'custom:2026-12-01..2026-12-05');
    expect(fiveDays.row?.metrics.commitsObserved).toEqual({ status: 'observed', value: 7 });
    expect(fiveDays.row?.metrics.activeDays).toEqual({ status: 'observed', value: 4 });
    expect(fiveDays.row?.metrics.longestStreak).toEqual({ status: 'observed', value: 3 });
    expect(fiveDays.row?.metrics.currentStreak).toEqual({ status: 'observed', value: 3 });
    expect(fiveDays.row?.metrics.avgCommitsPerActiveDay).toEqual({
      status: 'observed',
      value: 1.75,
    });
    expect(fiveDays.row?.metrics.mergeRate).toEqual({ status: 'observed', value: 83.3 });
    expect(fiveDays.row?.metrics.medianPrCycleSeconds).toEqual({
      value: null,
      status: 'unavailable',
    });

    const singleZero = resolveOverviewPeriod(d, 'custom:2026-12-02..2026-12-02');
    expect(singleZero.row?.metrics.commitsObserved).toEqual({ status: 'zero', value: 0 });
    expect(singleZero.row?.metrics.activeDays).toEqual({ status: 'zero', value: 0 });

    const singleOne = resolveOverviewPeriod(d, 'custom:2026-12-01..2026-12-01');
    expect(singleOne.row?.metrics.commitsObserved).toEqual({ status: 'observed', value: 1 });
    expect(singleOne.row?.metrics.activeDays).toEqual({ status: 'observed', value: 1 });

    // Manual 7d matches preset 7d identically
    const preset7d = resolveOverviewPeriod(d, '7d');
    const manual7d = resolveOverviewPeriod(d, 'custom:2026-12-01..2026-12-07');
    expect(manual7d.row?.metrics.commitsObserved).toEqual(preset7d.row?.metrics.commitsObserved);
    expect(manual7d.row?.metrics.activeDays).toEqual(preset7d.row?.metrics.activeDays);
    expect(manual7d.row?.metrics.longestStreak).toEqual(preset7d.row?.metrics.longestStreak);
    expect(manual7d.row?.metrics.mergeRate).toEqual(preset7d.row?.metrics.mergeRate);
  });

  it('returns undefined row for inverted or future custom ranges', () => {
    const dataset = visualPreviewDataset();
    expect(resolveOverviewPeriod(dataset, 'custom:2026-05-10..2026-05-01').row).toBeUndefined();
    expect(resolveOverviewPeriod(dataset, 'custom:2099-01-01..2099-01-10').row).toBeUndefined();
  });

  it('resolves published 7d and 90d rolling rows when daily granularity is unavailable', () => {
    const base = visualPreviewDataset();
    const r30 = base.periods.find(
      (p) => p.period.granularity === 'rolling' && p.period.days === 30,
    )!;
    const asOf = (r30.period as { asOf: string }).asOf;
    const mixed = {
      ...base,
      dataScope: 'private-aggregates' as const,
      granularity: {
        day: 'unavailable' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
      periods: [
        ...base.periods.filter((p) => p.period.granularity !== 'day'),
        {
          ...r30,
          period: { granularity: 'rolling' as const, days: 7 as const, asOf },
          metrics: { ...r30.metrics, commitsObserved: { status: 'partial' as const, value: 12 } },
        },
        {
          ...r30,
          period: { granularity: 'rolling' as const, days: 90 as const, asOf },
          metrics: { ...r30.metrics, commitsObserved: { status: 'partial' as const, value: 95 } },
        },
      ],
    };
    expect(resolveOverviewPeriod(mixed, '7d').row?.metrics.commitsObserved?.value).toBe(12);
    expect(resolveOverviewPeriod(mixed, '90d').row?.metrics.commitsObserved?.value).toBe(95);
    expect(resolveOverviewPeriod(mixed, '30d').row?.metrics.commitsObserved?.value).toBe(
      r30.metrics.commitsObserved?.value,
    );
  });
});
