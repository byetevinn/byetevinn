import { SCHEMA_VERSION, type PublicDataset } from './dataset.js';

/** Deterministic SYNTHETIC dataset for tests. Never represents real metrics. */
export function syntheticDataset(): PublicDataset {
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: '2026-02-05T12:00:00Z',
    methodologyVersion: 'm1',
    synthetic: true,
    displayTimezone: 'America/Sao_Paulo',
    sync: {
      state: 'ok',
      lastSuccessfulSyncAt: '2026-02-05T11:58:00Z',
      lastChangeAt: '2026-02-05T11:00:00Z',
      lastReconcileAt: null,
    },
    coverage: [{ source: 'prs', status: 'complete', from: '2025-01-01', to: '2026-02-04' }],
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
    languages: [{ language: 'TypeScript', percent: 70.5 }],
  };
}
