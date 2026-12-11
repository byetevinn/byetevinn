import { describe, expect, it } from 'vitest';
import { PeriodRecordSchema, PublicDatasetSchema, type MetricValue } from '@byetevinn/contracts';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';
import { buildSeries, formatMetricValue } from '../../../shared/data/metrics-helpers.js';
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

  it('forces real day/month aggregation without preset row, preserving incomplete lower bounds and never fabricating observed/zero on gaps', () => {
    const base = PublicDatasetSchema.parse(visualPreviewDataset());
    const dayTpl = base.periods.find((p) => p.period.granularity === 'day')!;
    const monthTpl = base.periods.find((p) => p.period.granularity === 'month')!;
    const mv = (
      value: number,
      status: 'observed' | 'zero' | 'partial' | 'incomplete',
    ): MetricValue => (status === 'zero' ? { status: 'zero', value: 0 } : { status, value });

    const novMonth = {
      ...monthTpl,
      period: { granularity: 'month' as const, month: '2026-11' },
      state: 'complete' as const,
      cohortMerged: 4,
      metrics: {
        ...monthTpl.metrics,
        commitsObserved: mv(20, 'observed'),
        activeDays: mv(10, 'observed'),
        prsCreated: mv(4, 'observed'),
        officialContributions: mv(30, 'observed'),
        linesAdded: mv(120, 'incomplete'),
        linesRemoved: mv(10, 'observed'),
        linesModified: mv(130, 'incomplete'),
        netGrowth: mv(110, 'incomplete'),
      },
    };
    const decDays = [
      { date: '2026-12-01', commits: 1, prs: 1, merged: 1, lines: 30 },
      { date: '2026-12-02', commits: 0, prs: 1, merged: 1, lines: 0 },
      // 2026-12-03 intentionally missing in gap test below; present here for full 7d forced aggregation
      { date: '2026-12-03', commits: 2, prs: 1, merged: 0, lines: 40 },
      { date: '2026-12-04', commits: 3, prs: 1, merged: 1, lines: 50 },
      { date: '2026-12-05', commits: 1, prs: 0, merged: 0, lines: 10 },
      { date: '2026-12-06', commits: 0, prs: 1, merged: 1, lines: 0 },
      { date: '2026-12-07', commits: 2, prs: 1, merged: 1, lines: 20 },
    ].map((x) => ({
      ...dayTpl,
      period: { granularity: 'day' as const, date: x.date },
      state: 'complete' as const,
      cohortMerged: x.merged,
      metrics: {
        ...dayTpl.metrics,
        commitsObserved: mv(x.commits, x.commits === 0 ? 'zero' : 'observed'),
        activeDays: mv(x.commits > 0 ? 1 : 0, x.commits === 0 ? 'zero' : 'observed'),
        prsCreated: mv(x.prs, x.prs === 0 ? 'zero' : 'observed'),
        officialContributions: mv(x.commits, x.commits === 0 ? 'zero' : 'observed'),
        linesAdded: mv(x.lines, x.lines === 0 ? 'zero' : 'observed'),
        linesRemoved: mv(0, 'zero'),
        linesModified: mv(x.lines, x.lines === 0 ? 'zero' : 'observed'),
        netGrowth: mv(x.lines, x.lines === 0 ? 'zero' : 'observed'),
      },
    }));

    const fullDataset = PublicDatasetSchema.parse({
      ...base,
      generatedAt: '2026-12-08T12:00:00Z',
      granularity: { day: 'available', month: 'available', year: 'available' },
      periods: [novMonth, ...decDays],
    });

    // Forced 7-day aggregation (NO rolling 7d row exists!) -> valid custom PeriodRecordSchema
    const forced7d = resolveOverviewPeriod(fullDataset, 'custom:2026-12-01..2026-12-07');
    expect(PeriodRecordSchema.parse(forced7d.row).period).toEqual({
      granularity: 'custom',
      from: '2026-12-01',
      to: '2026-12-07',
    });
    expect(forced7d.row?.metrics.commitsObserved).toEqual({ status: 'observed', value: 9 });
    expect(forced7d.row?.metrics.activeDays).toEqual({ status: 'observed', value: 5 });
    expect(forced7d.row?.metrics.longestStreak).toEqual({ status: 'observed', value: 3 });
    expect(forced7d.row?.metrics.mergeRate).toEqual({ status: 'observed', value: 83.3 });
    expect(formatMetricValue('en', 'mergeRate', forced7d.row?.metrics.mergeRate).text).toBe(
      '83.3%',
    );

    // Mixed month + days (2026-11-01..2026-12-05) with incomplete code volume preserved
    const mixed = resolveOverviewPeriod(fullDataset, 'custom:2026-11-01..2026-12-05');
    expect(PeriodRecordSchema.parse(mixed.row).state).toBe('complete');
    expect(mixed.row?.metrics.commitsObserved).toEqual({ status: 'observed', value: 27 });
    expect(mixed.row?.metrics.linesAdded).toEqual({ status: 'incomplete', value: 250 });
    expect(mixed.row?.metrics.mergeRate).toEqual({ status: 'observed', value: 87.5 });
    expect(mixed.row?.metrics.longestStreak).toEqual({ status: 'unavailable', value: null });

    // buildSeries preserves incomplete numeric lower bounds
    const monthSeries = buildSeries(fullDataset, 'linesAdded', 'month');
    expect(monthSeries.find((p) => p.label === '2026-11')).toMatchObject({
      value: 120,
      metricStatus: 'incomplete',
    });

    // Gap in daily coverage (remove 2026-12-03): valid partial custom PeriodRecord, never observed/zero or exact ratios
    const gappedDataset = PublicDatasetSchema.parse({
      ...fullDataset,
      periods: [novMonth, ...decDays.filter((d) => d.period.date !== '2026-12-03')],
    });
    const gapped = resolveOverviewPeriod(gappedDataset, 'custom:2026-12-01..2026-12-07');
    expect(PeriodRecordSchema.parse(gapped.row).state).toBe('partial');
    expect(gapped.row?.metrics.commitsObserved).toEqual({ status: 'incomplete', value: 7 });
    expect(gapped.row?.metrics.avgPrsPerWeek).toEqual({ status: 'incomplete', value: null });
    expect(gapped.row?.metrics.mergeRate).toEqual({ status: 'incomplete', value: null });
    expect(gapped.row?.metrics.longestStreak).toEqual({ status: 'unavailable', value: null });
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
