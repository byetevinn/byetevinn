import { SCHEMA_VERSION, type PublicDataset } from '../dataset/dataset.js';
export { visualPreviewDataset } from './visual.js';

/** Deterministic SYNTHETIC dataset for tests. Never represents real metrics. */
export function syntheticDataset(): PublicDataset {
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: '2026-02-05T12:00:00Z',
    methodologyVersion: 'm1',
    synthetic: true,
    dataScope: 'synthetic',
    granularity: { day: 'unavailable', month: 'available', year: 'available' },
    displayTimezone: 'America/Sao_Paulo',
    sync: {
      state: 'ok',
      lastAttemptAt: '2026-02-05T11:58:00Z',
      lastPartialSyncAt: null,
      lastFullSyncAt: '2026-02-05T11:58:00Z',
      lastChangeAt: '2026-02-05T11:00:00Z',
      lastFullReconcileAt: null,
    },
    coverage: [
      { source: 'prs', status: 'complete', from: '2025-01-01', to: '2026-02-04', limits: [] },
    ],
    periods: [
      {
        period: { granularity: 'month', month: '2026-01' },
        state: 'complete',
        metrics: {
          prsCreated: { status: 'observed', value: 12 },
          prsMergedAuthored: { status: 'observed', value: 10 },
          issuesCreated: { status: 'zero', value: 0 },
          linesAdded: { status: 'observed', value: 900 },
          linesRemoved: { status: 'observed', value: 1000 },
          linesModified: { status: 'observed', value: 1900 },
          netGrowth: { status: 'observed', value: -100 },
          avgPrsPerWeek: { status: 'observed', value: 2.75 },
          mergeRate: { status: 'observed', value: 83.3 },
          medianPrCycleSeconds: { status: 'observed', value: 5400 },
          reviewsSubmitted: { status: 'unavailable', value: null },
        },
      },
      {
        period: { granularity: 'month', month: '2026-03' },
        state: 'future',
        metrics: { prsCreated: { status: 'future', value: null } },
      },
    ],
    records: [
      {
        metric: 'prsCreated',
        window: { kind: 'history' },
        granularity: 'day',
        status: 'observed',
        value: 4,
        periods: ['2026-01-15'],
        tieCount: 1,
        coverage: { from: '2025-01-01', to: '2026-02-04', complete: true },
      },
    ],
    languages: [{ basis: 'repository-bytes', language: 'TypeScript', percent: 70.5 }],
  };
}

const record = (
  over: Partial<PublicDataset['records'][number]>,
): PublicDataset['records'][number] => ({
  metric: 'commitsObserved',
  window: { kind: 'history' },
  granularity: 'day',
  status: 'observed',
  value: 9,
  periods: ['2025-06-10'],
  tieCount: 1,
  coverage: { from: '2025-01-01', to: '2026-02-04', complete: true },
  ...over,
});

/**
 * Named deterministic SYNTHETIC datasets for the frontend and renderers (`synthetic: true`, which
 * the privacy gate refuses outside preview/test runs). They never represent real metrics.
 */
export function syntheticFixtures(): Record<string, PublicDataset> {
  const base = (): PublicDataset => structuredClone(syntheticDataset());
  const full = base();
  const empty: PublicDataset = {
    ...base(),
    sync: {
      state: 'never',
      lastAttemptAt: null,
      lastPartialSyncAt: null,
      lastFullSyncAt: null,
      lastChangeAt: null,
      lastFullReconcileAt: null,
    },
    coverage: [],
    periods: [],
    records: [],
    languages: [],
  };
  const partial = base();
  partial.coverage = [
    {
      source: 'prs',
      status: 'partial',
      from: '2025-09-01',
      to: '2026-02-04',
      limits: ['default-branch-only'],
    },
  ];
  partial.periods[0]!.metrics = {
    prsCreated: { status: 'incomplete', value: 7 },
    issuesCreated: { status: 'unavailable', value: null },
    reviewsSubmitted: { status: 'unavailable', value: null },
  };
  const openPeriod = base();
  openPeriod.periods.push({
    period: { granularity: 'month', month: '2026-02' },
    state: 'partial',
    metrics: {
      prsCreated: { status: 'partial', value: 3 },
      issuesCreated: { status: 'partial', value: 0 },
    },
  });
  const extreme = base();
  extreme.periods[0]!.metrics = {
    linesAdded: { status: 'observed', value: 4_000_000_000_000_000 },
    linesRemoved: { status: 'observed', value: 2_000_000_000_000_000 },
    linesModified: { status: 'observed', value: 6_000_000_000_000_000 },
    netGrowth: { status: 'observed', value: 2_000_000_000_000_000 },
    prsCreated: { status: 'observed', value: Number.MAX_SAFE_INTEGER },
  };
  const negative = base();
  negative.periods[0]!.metrics = {
    linesAdded: { status: 'observed', value: 100 },
    linesRemoved: { status: 'observed', value: 1_234_667 },
    linesModified: { status: 'observed', value: 1_234_767 },
    netGrowth: { status: 'observed', value: -1_234_567 },
  };
  negative.records = [record({ metric: 'netGrowth', value: -40, periods: ['2025-03-02'] })];
  const ties = base();
  ties.records = [record({ periods: ['2025-03-02', '2025-06-10', '2025-09-30'], tieCount: 3 })];
  const suppressed = base();
  suppressed.periods[0]!.metrics = {
    prsCreated: { status: 'suppressed', value: null },
    issuesCreated: { status: 'zero', value: 0 },
    linesAdded: { status: 'observed', value: 900 },
  };
  suppressed.records = [record({ status: 'suppressed', value: null, periods: [], tieCount: 0 })];
  const languages = base();
  languages.languages = [
    { basis: 'repository-bytes', language: 'TypeScript', percent: 61 },
    { basis: 'repository-bytes', language: 'Python', percent: 22 },
    { basis: 'repository-bytes', language: 'CSS', percent: 9 },
    { basis: 'observed-changes', language: 'TypeScript', percent: 80 },
    { basis: 'observed-changes', language: 'Shell', percent: 12 },
  ];
  const failure = base();
  failure.sync = {
    state: 'failed',
    lastAttemptAt: '2026-02-05T11:58:00Z',
    lastPartialSyncAt: null,
    lastFullSyncAt: '2026-02-03T11:58:00Z',
    lastChangeAt: '2026-02-03T11:00:00Z',
    lastFullReconcileAt: null,
  };
  failure.coverage = [
    { source: 'prs', status: 'partial', from: '2025-01-01', to: '2026-02-03', limits: [] },
  ];
  const dayCell = (date: string, v: number) => ({
    period: { granularity: 'day' as const, date },
    state: 'complete' as const,
    metrics: {
      commitsObserved:
        v === 0
          ? { status: 'zero' as const, value: 0 as const }
          : { status: 'observed' as const, value: v },
    },
  });
  const dailyAuthorized = base();
  dailyAuthorized.granularity.day = 'available';
  dailyAuthorized.periods.push(
    dayCell('2026-01-20', 7),
    dayCell('2026-01-21', 0),
    dayCell('2026-01-22', 12),
  );
  const dailySuppressed = base();
  dailySuppressed.granularity.day = 'suppressed';
  const dailyUnavailable = base();
  dailyUnavailable.granularity.day = 'not-authorized';
  const calendarPartial = base();
  calendarPartial.granularity.day = 'available';
  calendarPartial.coverage = [
    {
      source: 'commits',
      status: 'partial',
      from: '2026-01-21',
      to: '2026-02-04',
      limits: ['default-branch-only'],
    },
  ];
  calendarPartial.periods.push(
    {
      period: { granularity: 'day', date: '2026-01-20' },
      state: 'complete',
      metrics: { commitsObserved: { status: 'unavailable', value: null } },
    },
    {
      period: { granularity: 'day', date: '2026-01-21' },
      state: 'complete',
      metrics: { commitsObserved: { status: 'incomplete', value: 6 } },
    },
    {
      period: { granularity: 'day', date: '2026-01-22' },
      state: 'complete',
      metrics: { commitsObserved: { status: 'suppressed', value: null } },
    },
  );
  return {
    dailyAuthorized,
    dailySuppressed,
    dailyUnavailable,
    calendarPartial,
    full,
    empty,
    partial,
    openPeriod,
    extreme,
    negative,
    ties,
    suppressed,
    languages,
    failure,
  };
}
