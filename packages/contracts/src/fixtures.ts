import { SCHEMA_VERSION, type PublicDataset } from './dataset.js';

/** Deterministic SYNTHETIC dataset for tests. Never represents real metrics. */
export function syntheticDataset(): PublicDataset {
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: '2026-01-31T12:00:00Z',
    displayTimezone: 'America/Sao_Paulo',
    sync: {
      state: 'ok',
      lastSuccessfulSyncAt: '2026-01-31T11:58:00Z',
      lastChangeAt: '2026-01-31T11:00:00Z',
      lastReconcileAt: null,
    },
    coverage: [{ source: 'prs', status: 'complete', from: '2025-01-01', to: '2026-01-31' }],
    periods: [
      {
        period: { granularity: 'month', month: '2026-01' },
        state: 'complete',
        metrics: {
          prsCreated: { status: 'observed', value: 12 },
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
        period: { granularity: 'month', month: '2026-02' },
        state: 'future',
        metrics: { prsCreated: { status: 'future', value: null } },
      },
    ],
    records: [
      { metric: 'prsCreated', scope: 'day', value: 4, date: '2026-01-15', month: null, year: null },
    ],
    languages: [{ language: 'TypeScript', percent: 70.5 }],
  };
}
