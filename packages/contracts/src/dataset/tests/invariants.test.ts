import { describe, expect, it } from 'vitest';
import { ARITHMETIC, PublicDatasetSchema, RECORDABLE, relationIssues } from '../../index.js';
import { syntheticDataset } from '../../fixtures/index.js';

const make = (fn: (d: any) => void): unknown => {
  const d: any = structuredClone(syntheticDataset());
  fn(d);
  return d;
};
const ok = (fn: (d: any) => void): boolean => PublicDatasetSchema.safeParse(make(fn)).success;
const obs = (value: number) => ({ status: 'observed' as const, value });
const metrics = (d: any, m: Record<string, unknown>): void => {
  d.periods[0].metrics = m;
};
const rec = (over: object) => ({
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
const withRecord = (over: object) => ok((d) => (d.records = [rec(over)]));

describe('F14 arithmetic relations', () => {
  it('versions the catalog relations', () => {
    expect(ARITHMETIC.map((r) => r.result)).toEqual([
      'linesModified',
      'netGrowth',
      'excludedVolume',
    ]);
  });
  it('accepts consistent raw/adjusted/excluded volumes', () => {
    expect(
      ok((d) =>
        metrics(d, { rawVolume: obs(100), adjustedVolume: obs(70), excludedVolume: obs(30) }),
      ),
    ).toBe(true);
  });
  it('rejects inconsistent excluded volume and adjusted above raw', () => {
    expect(
      ok((d) =>
        metrics(d, { rawVolume: obs(100), adjustedVolume: obs(70), excludedVolume: obs(31) }),
      ),
    ).toBe(false);
    expect(ok((d) => metrics(d, { rawVolume: obs(10), adjustedVolume: obs(20) }))).toBe(false);
  });
  it('rejects inconsistent modified lines and net growth', () => {
    expect(ok((d) => (d.periods[0].metrics.linesModified = obs(1)))).toBe(false);
    expect(ok((d) => (d.periods[0].metrics.netGrowth = obs(5)))).toBe(false);
  });
  it('does not compare values that are not fully observed', () => {
    const partial = { status: 'incomplete' as const, value: 5 };
    expect(
      relationIssues({ rawVolume: obs(100), adjustedVolume: obs(70), excludedVolume: partial }),
    ).toEqual([]);
    expect(relationIssues({ rawVolume: obs(100), excludedVolume: obs(30) })).toEqual([]);
  });
  it('rejects average without denominator and impossible streaks', () => {
    expect(ok((d) => metrics(d, { activeDays: obs(0), avgCommitsPerActiveDay: obs(2) }))).toBe(
      false,
    );
    expect(
      ok((d) =>
        metrics(d, {
          activeDays: obs(0),
          avgCommitsPerActiveDay: { status: 'unavailable', value: null },
        }),
      ),
    ).toBe(true);
    expect(ok((d) => metrics(d, { currentStreak: obs(5), longestStreak: obs(3) }))).toBe(false);
    expect(ok((d) => metrics(d, { activeDays: obs(32) }))).toBe(false);
  });
});

describe('F15 records contract', () => {
  it('covers the 17 recordable metrics including signed growth', () => {
    expect(RECORDABLE).toContain('netGrowth');
    expect(RECORDABLE).toContain('prsMergedByMe');
    expect(RECORDABLE).toHaveLength(17);
  });
  it('separates window from granularity (best day in a year vs in history)', () => {
    expect(withRecord({ window: { kind: 'year', year: 2025 } })).toBe(true);
    expect(withRecord({ window: { kind: 'year', year: 2026 } })).toBe(false); // period outside window
    expect(
      withRecord({ granularity: 'year', window: { kind: 'year', year: 2025 }, periods: ['2025'] }),
    ).toBe(false);
    expect(withRecord({ granularity: 'year', periods: ['2025'] })).toBe(true);
    expect(withRecord({ granularity: 'month', periods: ['2025-06'] })).toBe(true);
  });
  it('accepts negative net growth and rejects negative counts', () => {
    expect(withRecord({ metric: 'netGrowth', value: -40 })).toBe(true);
    expect(withRecord({ value: -1 })).toBe(false);
  });
  it('supports deterministic ties and validates them', () => {
    expect(withRecord({ periods: ['2025-06-10', '2025-07-01'], tieCount: 2 })).toBe(true);
    expect(withRecord({ periods: ['2025-07-01', '2025-06-10'], tieCount: 2 })).toBe(false);
    expect(withRecord({ periods: ['2025-06-10', '2025-06-10'], tieCount: 2 })).toBe(false);
    expect(withRecord({ tieCount: 0 })).toBe(false);
    expect(withRecord({ periods: ['2025-06-10', '2025-07-01'], tieCount: 1 })).toBe(false);
  });
  it('never claims career records with incomplete coverage', () => {
    const coverage = { from: '2025-01-01', to: '2026-02-04', complete: false };
    expect(withRecord({ coverage })).toBe(false);
    expect(withRecord({ coverage, status: 'incomplete' })).toBe(true);
    expect(withRecord({ coverage: { from: '2025-07-01', to: '2026-02-04', complete: true } })).toBe(
      false,
    );
  });
  it('requires status and value to agree and streaks to use streak granularity', () => {
    expect(withRecord({ status: 'suppressed' })).toBe(false);
    expect(withRecord({ status: 'suppressed', value: null, periods: [], tieCount: 0 })).toBe(true);
    expect(withRecord({ metric: 'longestStreak', granularity: 'day' })).toBe(false);
    expect(
      withRecord({
        metric: 'longestStreak',
        granularity: 'streak',
        periods: ['2025-06-01..2025-06-10'],
        value: 10,
      }),
    ).toBe(true);
  });
  it('rejects malformed period strings without throwing', () => {
    expect(withRecord({ granularity: 'month', periods: ['2025-13'] })).toBe(false);
    expect(withRecord({ periods: ['2025-02-30'] })).toBe(false);
  });
  it('rejects duplicate records and conflicts with period cells', () => {
    expect(ok((d) => (d.records = [rec({}), rec({ value: 10 })]))).toBe(false);
    const cell = (value: number) => (d: any) => {
      d.granularity.day = 'available';
      d.periods.push({
        period: { granularity: 'day', date: '2025-06-10' },
        state: 'complete',
        metrics: { commitsObserved: obs(value) },
      });
      d.records = [rec({})];
    };
    expect(ok(cell(9))).toBe(true);
    expect(ok(cell(8))).toBe(false); // record says 9 for that day
    expect(
      ok((d) => {
        cell(12)(d);
      }),
    ).toBe(false);
  });
});

describe('F16 semantic invariants', () => {
  it('rejects duplicate periods, languages and coverage', () => {
    expect(ok((d) => d.periods.push(structuredClone(d.periods[0])))).toBe(false);
    expect(
      ok(
        (d) =>
          (d.languages = [
            { language: 'Python', percent: 10 },
            { language: 'Python', percent: 5 },
          ]),
      ),
    ).toBe(false);
    expect(ok((d) => d.coverage.push(structuredClone(d.coverage[0])))).toBe(false);
  });
  it('couples period state to the generation date', () => {
    expect(ok((d) => (d.periods[1].state = 'partial'))).toBe(false);
    expect(ok((d) => (d.periods[0].state = 'future'))).toBe(false);
    expect(ok((d) => (d.periods[0].metrics.prsCreated = { status: 'observed', value: 1 }))).toBe(
      true,
    );
  });
  it('rejects future metrics in a complete period and exact values in partial ones', () => {
    expect(
      ok((d) =>
        d.periods.push({
          period: { granularity: 'month', month: '2026-02' },
          state: 'partial',
          metrics: { prsCreated: obs(1) },
        }),
      ),
    ).toBe(false);
    expect(
      ok((d) =>
        d.periods.push({
          period: { granularity: 'month', month: '2026-02' },
          state: 'partial',
          metrics: { prsCreated: { status: 'partial', value: 1 } },
        }),
      ),
    ).toBe(true);
  });
  it('checks sync and timestamps coherence', () => {
    expect(ok((d) => (d.sync.state = 'never'))).toBe(false);
    expect(ok((d) => (d.sync.lastAttemptAt = null))).toBe(false);
    expect(ok((d) => (d.sync.lastFullSyncAt = '2026-02-05T11:00:00Z'))).toBe(false); // ok => full === attempt
    expect(ok((d) => (d.sync.lastAttemptAt = '2026-03-01T00:00:00Z'))).toBe(false);
    expect(ok((d) => (d.sync.lastPartialSyncAt = '2026-02-05T11:59:00Z'))).toBe(false); // after the attempt
    expect(ok((d) => (d.sync.lastChangeAt = '2026-02-05T11:59:00Z'))).toBe(false); // change after last sync
    expect(ok((d) => (d.sync.lastFullReconcileAt = '2026-02-05T11:00:00Z'))).toBe(true);
    expect(
      ok((d) => {
        d.sync.state = 'partial';
        d.sync.lastPartialSyncAt = d.sync.lastAttemptAt;
      }),
    ).toBe(true);
    expect(
      ok((d) => {
        d.sync.state = 'partial';
      }),
    ).toBe(false);
  });
  it('couples granularity policy to the published periods', () => {
    const day = {
      period: { granularity: 'day', date: '2025-06-10' },
      state: 'complete',
      metrics: {},
    };
    expect(ok((d) => d.periods.push(day))).toBe(false); // day not available
    expect(
      ok((d) => {
        d.granularity.day = 'available';
        d.periods.push(day);
      }),
    ).toBe(true);
    expect(
      ok((d) => {
        d.granularity.day = 'suppressed';
        d.periods.push(day);
      }),
    ).toBe(false);
    expect(ok((d) => (d.dataScope = 'public-sources'))).toBe(false); // synthetic data needs the synthetic scope
  });
  it('checks coverage status against its range and the present', () => {
    expect(ok((d) => (d.coverage[0].status = 'unavailable'))).toBe(false);
    expect(ok((d) => (d.coverage[0].to = '2026-02-06'))).toBe(false);
  });
  it('requires children to sum to the parent only when all are comparable', () => {
    const year =
      (v: number, drop = false) =>
      (d: any) => {
        d.periods = [
          {
            period: { granularity: 'year', year: 2025 },
            state: 'complete',
            metrics: { prsCreated: obs(v) },
          },
        ];
        for (let m = 1; m <= 12; m++) {
          if (drop && m === 12) continue;
          d.periods.push({
            period: { granularity: 'month', month: `2025-${String(m).padStart(2, '0')}` },
            state: 'complete',
            metrics: { prsCreated: obs(1) },
          });
        }
      };
    expect(ok(year(12))).toBe(true);
    expect(ok(year(13))).toBe(false);
    expect(ok(year(13, true))).toBe(true); // missing month: not comparable
  });
  it('tolerates explicit undefined metrics and unsafe numbers without throwing', () => {
    expect(() =>
      PublicDatasetSchema.safeParse(make((d) => (d.periods[0].metrics.mergeRate = undefined))),
    ).not.toThrow();
    expect(ok((d) => metrics(d, { prsCreated: obs(Number.MAX_SAFE_INTEGER + 2) }))).toBe(false);
    expect(ok((d) => metrics(d, { prsCreated: obs(Number.MAX_SAFE_INTEGER) }))).toBe(true);
  });
  it('keeps unavailable distinct from zero', () => {
    expect(ok((d) => metrics(d, { prsCreated: { status: 'unavailable', value: 0 } }))).toBe(false);
  });
  it('rejects garbage without throwing and exposes only constant codes', () => {
    for (const bad of [
      null,
      1,
      'x',
      [],
      { periods: [{ period: { granularity: 'month', month: 'zz' } }] },
    ]) {
      const r = PublicDatasetSchema.safeParse(bad);
      expect(r.success).toBe(false);
    }
    const r = PublicDatasetSchema.safeParse(make((d) => (d.generatedAt = 'ghp_secret')));
    expect(JSON.stringify(r)).not.toContain('ghp_secret');
  });
});
