import { describe, expect, it } from 'vitest';
import type { Coverage } from '../../aggregation/coverage.js';
import { buildDataset } from '../../dataset/dataset-build.js';

const sync = (ts: string) => ({
  state: 'ok' as const,
  lastAttemptAt: ts,
  lastPartialSyncAt: ts,
  lastFullSyncAt: ts,
  lastChangeAt: ts,
  lastFullReconcileAt: null,
});

describe('F01 & A8: local-only months and daily periods', () => {
  it('emits all covered months by default (RN09) and supports 25-month cap when allMonths is false', () => {
    const cov: Coverage[] = [
      { source: 'commits', status: 'complete', from: '2021-11-28', to: '2026-12-04' },
    ];
    const baseInput = {
      events: [],
      disclosed: new Set(['repo:1']),
      coverage: cov,
      generatedAt: '2026-12-04T15:00:00Z',
      methodologyVersion: 'm1',
      sync: sync('2026-12-04T15:00:00Z'),
      languages: [],
    };
    const allDefaultMonths = buildDataset({ ...baseInput, synthetic: true }).dataset.periods.filter(
      (p) => p.period.granularity === 'month',
    );
    expect(allDefaultMonths).toHaveLength(62);
    expect(allDefaultMonths[0]?.period).toEqual({ granularity: 'month', month: '2021-11' });
    expect(allDefaultMonths.at(-1)?.period).toEqual({ granularity: 'month', month: '2026-12' });

    const cappedMonths = buildDataset({
      ...baseInput,
      synthetic: true,
      allMonths: false,
    }).dataset.periods.filter((p) => p.period.granularity === 'month');
    expect(cappedMonths).toHaveLength(25);
    expect(cappedMonths[0]?.period).toEqual({ granularity: 'month', month: '2024-12' });

    const local = buildDataset({
      ...baseInput,
      synthetic: false,
      dataScope: 'private-aggregates',
      localOnly: true,
      allMonths: true,
    }).dataset;
    expect(local.localOnly).toBe(true);
    const localMonths = local.periods.filter((p) => p.period.granularity === 'month');
    expect(localMonths).toHaveLength(62);
    expect(localMonths[0]?.period).toEqual({ granularity: 'month', month: '2021-11' });
    expect(localMonths.at(-1)?.period).toEqual({ granularity: 'month', month: '2026-12' });
  });

  it('emits all covered days (including leap day) when allDays is true and preserves day-month parity', () => {
    const cov: Coverage[] = [
      { source: 'commits', status: 'complete', from: '2024-02-01', to: '2024-04-15' },
    ];
    const evs = [
      {
        id: 'commit.authored:1',
        kind: 'commit.authored' as const,
        sourceId: 'repo:1',
        occurredAt: '2024-02-29T15:00:00Z',
        updatedAt: '2024-02-29T15:00:00Z',
      },
      {
        id: 'commit.authored:2',
        kind: 'commit.authored' as const,
        sourceId: 'repo:1',
        occurredAt: '2024-04-15T15:00:00Z',
        updatedAt: '2024-04-15T15:00:00Z',
      },
    ];
    const baseInput = {
      events: evs,
      disclosed: new Set(['repo:1']),
      coverage: cov,
      generatedAt: '2024-04-15T18:00:00Z',
      methodologyVersion: 'm1',
      sync: sync('2024-04-15T18:00:00Z'),
      languages: [],
      synthetic: false,
      dataScope: 'private-aggregates' as const,
      localOnly: true,
      granularity: {
        day: 'available' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
    };
    const d31 = buildDataset(baseInput).dataset;
    expect(d31.periods.filter((p) => p.period.granularity === 'day')).toHaveLength(31);

    const dAll = buildDataset({ ...baseInput, allDays: true }).dataset;
    const days = dAll.periods.filter((p) => p.period.granularity === 'day');
    expect(days).toHaveLength(75);
    const feb29 = days.find(
      (p) => p.period.granularity === 'day' && p.period.date === '2024-02-29',
    );
    expect(feb29?.state).toBe('complete');
    expect(feb29?.metrics.commitsObserved?.value).toBe(1);
    const apr15 = days.find(
      (p) => p.period.granularity === 'day' && p.period.date === '2024-04-15',
    );
    expect(apr15?.state).toBe('partial');
    const febDaysSum = days
      .filter((p) => p.period.granularity === 'day' && p.period.date.startsWith('2024-02-'))
      .reduce((acc, p) => acc + (p.metrics.commitsObserved?.value ?? 0), 0);
    const febMonth = dAll.periods.find(
      (p) => p.period.granularity === 'month' && p.period.month === '2024-02',
    );
    expect(febDaysSum).toBe(febMonth?.metrics.commitsObserved?.value);
  });
});
