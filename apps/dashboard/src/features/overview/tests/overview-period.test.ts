import { describe, expect, it } from 'vitest';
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
    // Non-additive metrics (ratios, averages, durations, streaks) are never summed
    expect(custom.row?.metrics.mergeRate).toEqual({ value: null, status: 'unavailable' });
    expect(custom.row?.metrics.longestStreak).toEqual({ value: null, status: 'unavailable' });
    expect(custom.row?.metrics.medianPrCycleSeconds).toEqual({
      value: null,
      status: 'unavailable',
    });
    expect(kpiComparison(dataset, 'commitsObserved', custom)).toBeNull();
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
