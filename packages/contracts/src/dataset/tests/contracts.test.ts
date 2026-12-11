import { describe, expect, it } from 'vitest';
import { METRICS, PublicDatasetSchema, isValidValue, type PublicDataset } from '../../index.js';
import { syntheticDataset } from '../../fixtures/index.js';

const clone = (): PublicDataset => structuredClone(syntheticDataset());
const valid = (d: unknown): boolean => PublicDatasetSchema.safeParse(d).success;
const mutate = (fn: (d: any) => void): unknown => {
  const d = clone();
  fn(d);
  return d;
};

describe('public dataset contract', () => {
  it('accepts the synthetic fixture', () => {
    expect(valid(clone())).toBe(true);
  });

  it('rejects unknown metrics and extra fields at every level', () => {
    expect(
      valid(mutate((d) => (d.periods[0].metrics.secretMetric = { status: 'observed', value: 1 }))),
    ).toBe(false);
    expect(valid(mutate((d) => (d.extra = 1)))).toBe(false);
    expect(valid(mutate((d) => (d.periods[0].extra = 1)))).toBe(false);
    expect(valid(mutate((d) => (d.periods[0].metrics.prsCreated.extra = 1)))).toBe(false);
    expect(valid(mutate((d) => (d.sync.extra = 1)))).toBe(false);
  });

  it('enforces per-metric constraints', () => {
    const set = (id: string, value: number) =>
      mutate((d) => {
        d.periods[0].metrics = {};
        d.periods[0].metrics[id] = { status: 'observed', value };
      });
    expect(valid(set('prsCreated', -1))).toBe(false);
    expect(valid(set('prsCreated', 1.5))).toBe(false);
    expect(valid(set('netGrowth', -250))).toBe(true);
    expect(valid(set('avgPrsPerWeek', 2.5))).toBe(true);
    expect(valid(set('avgPrsPerWeek', -0.1))).toBe(false);
    expect(valid(set('mergeRate', 100))).toBe(true);
    expect(valid(set('mergeRate', 100.1))).toBe(false);
    expect(valid(set('medianPrCycleSeconds', 3600.5))).toBe(true);
    expect(valid(set('prsCreated', Number.NaN))).toBe(false);
    expect(valid(set('prsCreated', Number.POSITIVE_INFINITY))).toBe(false);
  });

  it('keeps unavailable distinct from zero and rejects incoherent statuses', () => {
    const st = (s: object) => mutate((d) => (d.periods[0].metrics.prsCreated = s));
    expect(valid(st({ status: 'unavailable', value: null }))).toBe(true);
    expect(valid(st({ status: 'unavailable', value: 0 }))).toBe(false);
    expect(valid(st({ status: 'zero', value: 3 }))).toBe(false);
    expect(valid(st({ status: 'suppressed', value: 3 }))).toBe(false);
    expect(valid(st({ status: 'observed', value: null }))).toBe(false);
    expect(valid(st({ status: 'incomplete', value: null }))).toBe(true);
    expect(valid(st({ status: 'partial', value: 3 }))).toBe(false); // complete period
    expect(valid(st({ status: 'incomplete', value: 3 }))).toBe(true);
    expect(valid(st({ status: 'observed', value: 3, suppressed: false }))).toBe(false);
  });

  it('couples future periods and future statuses', () => {
    expect(
      valid(mutate((d) => (d.periods[1].metrics.prsCreated = { status: 'observed', value: 1 }))),
    ).toBe(false);
    expect(
      valid(mutate((d) => (d.periods[0].metrics.prsCreated = { status: 'future', value: null }))),
    ).toBe(false);
  });

  it('validates real dates, ranges and period shapes', () => {
    const p = (period: object, state = 'complete') =>
      mutate((d) => {
        d.granularity.day = 'available';
        d.periods[0].period = period;
        d.periods[0].state = state;
        d.periods[0].metrics = {};
      });
    expect(valid(p({ granularity: 'day', date: '2026-02-30' }))).toBe(false);
    expect(valid(p({ granularity: 'day', date: '2025-02-28' }))).toBe(true);
    expect(valid(p({ granularity: 'day', date: '2024-02-29' }))).toBe(true);
    expect(valid(p({ granularity: 'month', month: '2026-13' }))).toBe(false);
    expect(valid(p({ granularity: 'year', year: 1999 }))).toBe(false);
    expect(valid(p({ granularity: 'rolling', days: 30, asOf: '2026-02-04' }))).toBe(true);
    expect(valid(p({ granularity: 'rolling', days: 7, asOf: '2026-02-04' }))).toBe(true);
    expect(valid(p({ granularity: 'rolling', days: 90, asOf: '2026-02-04' }))).toBe(true);
    expect(valid(p({ granularity: 'rolling', days: 15, asOf: '2026-02-04' }))).toBe(false);
    expect(valid(p({ granularity: 'custom', from: '2026-01-02', to: '2026-01-01' }))).toBe(false);
    expect(valid(p({ granularity: 'custom', from: '2026-01-01', to: '2026-01-31' }))).toBe(true);
    expect(valid(p({ granularity: 'history', from: null }, 'partial'))).toBe(true);
    expect(valid(p({ granularity: 'day', date: '2025-01-01', extra: 1 }))).toBe(false);
  });

  it('validates coverage, sync and languages', () => {
    expect(valid(mutate((d) => (d.records[0].metric = 'activeDays')))).toBe(false);
    expect(valid(mutate((d) => (d.records[0].value = -1)))).toBe(false);
    expect(valid(mutate((d) => (d.coverage[0].from = '2027-01-01')))).toBe(false);
    expect(valid(mutate((d) => (d.coverage[0].source = 'private-repo')))).toBe(false);
    expect(valid(mutate((d) => (d.sync.state = 'weird')))).toBe(false);
    expect(valid(mutate((d) => (d.generatedAt = '2026-01-31')))).toBe(false);
    expect(valid(mutate((d) => (d.languages[0].language = 'InternalDSL')))).toBe(false);
    expect(valid(mutate((d) => (d.languages[0].percent = 101)))).toBe(false);
    expect(valid(mutate((d) => d.languages.push({ language: 'Python', percent: 40 })))).toBe(false);
  });

  it('versions the schema by major', () => {
    expect(valid(mutate((d) => (d.schemaVersion = '3.4.2')))).toBe(true);
    expect(valid(mutate((d) => (d.schemaVersion = '2.0.0')))).toBe(false);
    expect(valid(mutate((d) => (d.schemaVersion = '4.0.0')))).toBe(false);
    expect(valid(mutate((d) => (d.displayTimezone = 'UTC')))).toBe(false);
  });

  it('catalog kinds drive value validation', () => {
    expect(isValidValue(METRICS.netGrowth === 'signed' ? 'signed' : 'count', -5)).toBe(true);
    expect(isValidValue('count', -5)).toBe(false);
    expect(isValidValue('percent', 50.5)).toBe(true);
  });

  it('validates cohortMerged relations and maintains 3.0.0 backward compatibility', () => {
    // 3.0.0 snapshot without cohortMerged is accepted by 3.1.0 consumer
    expect(
      valid(
        mutate((d) => {
          d.schemaVersion = '3.0.0';
          for (const p of d.periods) delete p.cohortMerged;
        }),
      ),
    ).toBe(true);

    // Rejects cohortMerged > prsCreated
    expect(
      valid(
        mutate((d) => {
          const p = d.periods[0]!;
          p.metrics.prsCreated = { status: 'observed', value: 2 };
          p.cohortMerged = 3;
        }),
      ),
    ).toBe(false);

    // Rejects cohortMerged when prsCreated is suppressed or unavailable
    expect(
      valid(
        mutate((d) => {
          const p = d.periods[0]!;
          p.metrics.prsCreated = { status: 'suppressed', value: null };
          p.cohortMerged = 1;
        }),
      ),
    ).toBe(false);
  });
});
