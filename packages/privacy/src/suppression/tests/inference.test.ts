import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { PrivacyError, publishDataset, type ApprovedDataset } from '../../index.js';

const AUTH = { authorized: true, allowSynthetic: true };
const base = (): any => {
  const d: any = structuredClone(syntheticDataset());
  d.granularity.day = 'available';
  return d;
};
const obs = (value: number) => ({ status: 'observed', value });
const part = (value: number) => ({ status: 'partial', value });
const SUP = { status: 'suppressed', value: null };
const NEXT = '2026-02-05T12:05:00Z';

type Prev = Parameters<typeof publishDataset>[2]['previous'];
const publish = (
  d: unknown,
  previous: Prev = 'first-publication',
  policy?: object,
): ApprovedDataset =>
  publishDataset(d, AUTH, { previous, ...(policy && { policy: policy as never }) });
const codeOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return e instanceof PrivacyError ? e.code : 'OTHER';
  }
  return 'NONE';
};
const day = (date: string, metrics: object, state = 'complete') => ({
  period: { granularity: 'day', date },
  state,
  metrics,
});
const record = (over: object = {}) => ({
  metric: 'commitsObserved',
  window: { kind: 'history' },
  granularity: 'day',
  status: 'observed',
  value: 9,
  periods: ['2026-01-10'],
  tieCount: 1,
  coverage: { from: '2025-01-01', to: '2026-02-04', complete: true },
  ...over,
});
const cell = (out: ApprovedDataset, i: number, id: string): unknown =>
  (out.periods[i]!.metrics as any)[id];

describe('F13 previous-state validation (fail-closed)', () => {
  it('requires an explicit previous state', () => {
    expect(codeOf(() => publishDataset(base(), AUTH, {} as never))).toBe('PREVIOUS_STATE_MISSING');
    expect(codeOf(() => publishDataset(base(), AUTH, undefined as never))).toBe(
      'PREVIOUS_STATE_MISSING',
    );
    expect(codeOf(() => publish(base()))).toBe('NONE');
  });
  it('rejects invalid, sensitive or newer previous snapshots', () => {
    expect(codeOf(() => publish(base(), { nope: 1 } as never))).toBe('PREVIOUS_STATE_INVALID');
    const dirty = base();
    dirty.coverage[0].from = 'ghp_' + 'a'.repeat(36);
    expect(codeOf(() => publish(base(), dirty))).toBe('SENSITIVE_CONTENT');
    const future = base();
    future.generatedAt = '2026-02-06T00:00:00Z';
    expect(codeOf(() => publish(base(), future))).toBe('PREVIOUS_STATE_INCONSISTENT');
  });
  it('validates the language policy', () => {
    for (const minLanguagePercent of [0, 0.1, 60, Number.NaN])
      expect(
        codeOf(() => publish(base(), 'first-publication', { minCount: 5, minLanguagePercent })),
      ).toBe('POLICY_INVALID');
  });
});

describe('F13 records', () => {
  const withRecords = (cells: object[], records: object[]) => {
    const d = base();
    d.periods.push(...cells);
    d.records = records;
    return d;
  };
  it('hides a record whose period cell was suppressed', () => {
    const out = publish(withRecords([day('2026-01-10', { commitsObserved: SUP })], [record()]));
    expect(out.records[0]).toMatchObject({
      status: 'suppressed',
      value: null,
      periods: [],
      tieCount: 0,
    });
  });
  it('hides a record that bounds a hidden total (month cell hidden by a small count)', () => {
    const out = publish(
      withRecords(
        [
          {
            period: { granularity: 'month', month: '2025-12' },
            state: 'complete',
            metrics: { commitsObserved: obs(3) },
          },
        ],
        [record({ granularity: 'month', periods: ['2025-12'], value: 3 })],
      ),
    );
    expect(out.records[0]!.status).toBe('suppressed');
  });
  it('hides small record values and keeps large ones', () => {
    expect(publish(withRecords([], [record({ value: 3 })])).records[0]!.status).toBe('suppressed');
    expect(publish(withRecords([], [record({ value: 9 })])).records[0]!.status).toBe('observed');
  });
  it('hides related-metric records together', () => {
    const out = publish(
      withRecords(
        [],
        [record({ metric: 'linesAdded', value: 50 }), record({ metric: 'linesRemoved', value: 2 })],
      ),
    );
    expect(out.records.map((r) => r.status)).toEqual(['suppressed', 'suppressed']);
  });
  it('keeps a record hidden once hidden in the previous snapshot', () => {
    const prev = publish(withRecords([], [record({ value: 3 })]));
    const next = withRecords([], [record({ value: 9 })]);
    next.generatedAt = NEXT;
    expect(publish(next, prev).records[0]!.status).toBe('suppressed');
  });
  it('holds a record that moved by less than the threshold', () => {
    const prev = publish(withRecords([], [record({ value: 20 })]));
    const next = withRecords([], [record({ value: 22 })]);
    next.generatedAt = NEXT;
    expect(publish(next, prev).records[0]!.value).toBe(20);
    next.records = [record({ value: 30 })];
    expect(publish(next, prev).records[0]!.value).toBe(30);
  });
});

describe('F13/F14 derived figures, relations and totals', () => {
  it('hides averages, rates and medians that would reveal a hidden count', () => {
    const d = base();
    d.periods[0].metrics = {
      prsCreated: obs(3),
      avgPrsPerWeek: obs(0.7),
      mergeRate: obs(50),
      medianPrCycleSeconds: obs(100),
      issuesCreated: obs(40),
    };
    const out = publish(d);
    for (const id of ['prsCreated', 'avgPrsPerWeek', 'mergeRate', 'medianPrCycleSeconds'])
      expect(cell(out, 0, id)).toEqual(SUP);
    expect(cell(out, 0, 'issuesCreated')).toEqual(obs(40));
  });
  it('hides derived figures whose sources are not published', () => {
    const d = base();
    d.periods[0].metrics = {
      medianPrCycleSeconds: obs(100),
      mergeRate: obs(50),
      prsCreated: obs(40),
    };
    const out = publish(d);
    expect(cell(out, 0, 'medianPrCycleSeconds')).toEqual(SUP);
    expect(cell(out, 0, 'mergeRate')).toEqual(SUP);
    expect(cell(out, 0, 'prsCreated')).toEqual(obs(40));
  });
  it('hides raw, adjusted and excluded volume together', () => {
    for (const hide of ['rawVolume', 'adjustedVolume', 'excludedVolume']) {
      const d = base();
      const m: any = { rawVolume: obs(1000), adjustedVolume: obs(700), excludedVolume: obs(300) };
      m[hide] = { ...m[hide] };
      d.periods[0].metrics = {
        ...m,
        rawVolume: hide === 'rawVolume' ? SUP : m.rawVolume,
        adjustedVolume: hide === 'adjustedVolume' ? SUP : m.adjustedVolume,
        excludedVolume: hide === 'excludedVolume' ? SUP : m.excludedVolume,
      };
      const out = publish(d);
      for (const id of ['rawVolume', 'adjustedVolume', 'excludedVolume'])
        expect(cell(out, 0, id)).toEqual(SUP);
    }
  });
  it('hides subtotals and totals around a hidden day', () => {
    const d = base();
    d.periods.push(day('2026-01-10', { prsCreated: obs(2) }), {
      period: { granularity: 'year', year: 2026 },
      state: 'partial',
      metrics: { prsCreated: part(400) },
    });
    const out = publish(d);
    expect([0, 2, 3].map((i) => cell(out, i, 'prsCreated'))).toEqual([SUP, SUP, SUP]);
  });
  it('hides overlapping rolling windows and custom periods, keeps disjoint ones', () => {
    const d = base();
    d.periods = [
      day('2026-01-10', { prsCreated: obs(2) }),
      {
        period: { granularity: 'rolling', days: 30, asOf: '2026-02-04' },
        state: 'complete',
        metrics: { prsCreated: obs(50) },
      },
      {
        period: { granularity: 'rolling', days: 30, asOf: '2026-01-05' },
        state: 'complete',
        metrics: { prsCreated: obs(40) },
      },
      {
        period: { granularity: 'custom', from: '2026-01-08', to: '2026-01-20' },
        state: 'complete',
        metrics: { prsCreated: obs(30) },
      },
      {
        period: { granularity: 'custom', from: '2026-01-11', to: '2026-01-20' },
        state: 'complete',
        metrics: { prsCreated: obs(25) },
      },
    ];
    const out = publish(d);
    expect([0, 1, 3].map((i) => cell(out, i, 'prsCreated'))).toEqual([SUP, SUP, SUP]);
    expect(cell(out, 2, 'prsCreated')).toEqual(obs(40));
    expect(cell(out, 4, 'prsCreated')).toEqual(obs(25));
  });
});

describe('F13 small increments between snapshots', () => {
  const month = (v: object) => {
    const d = base();
    d.generatedAt = NEXT;
    d.periods[0].metrics = v;
    return d;
  };
  it('republishes the previous value for changes below the threshold', () => {
    const prev = publish(month({ prsCreated: obs(12) }));
    expect(cell(publish(month({ prsCreated: obs(14) }), prev), 0, 'prsCreated')).toEqual(obs(12));
    expect(cell(publish(month({ prsCreated: obs(17) }), prev), 0, 'prsCreated')).toEqual(obs(17));
  });
  it('holds related members together and keeps relations coherent', () => {
    const m = (a: number, r: number) => ({
      linesAdded: obs(a),
      linesRemoved: obs(r),
      linesModified: obs(a + r),
      netGrowth: obs(a - r),
    });
    const prev = publish(month(m(900, 1000)));
    const out = publish(month(m(902, 1000)), prev);
    expect(cell(out, 0, 'linesAdded')).toEqual(obs(900));
    expect(cell(out, 0, 'linesModified')).toEqual(obs(1900));
    expect(cell(out, 0, 'netGrowth')).toEqual(obs(-100));
  });
  it('holds derived figures with their held source', () => {
    const prev = publish(month({ prsCreated: obs(12), avgPrsPerWeek: obs(2.75) }));
    const out = publish(month({ prsCreated: obs(13), avgPrsPerWeek: obs(3) }), prev);
    expect(cell(out, 0, 'avgPrsPerWeek')).toEqual(obs(2.75));
  });
  it('suppresses (instead of holding) when the status changed with a small delta', () => {
    const prev = publish(month({ prsCreated: { status: 'zero', value: 0 } }));
    expect(cell(publish(month({ prsCreated: obs(6) }), prev), 0, 'prsCreated')).toEqual(obs(6));
  });
  it('does not hide an open period forever after one small value', () => {
    const open = (v: number) => {
      const d = base();
      d.periods = [
        {
          period: { granularity: 'month', month: '2026-02' },
          state: 'partial',
          metrics: { prsCreated: part(v) },
        },
      ];
      return d;
    };
    const prev = publish(open(2));
    const later = open(40);
    later.generatedAt = NEXT;
    expect(cell(publish(later, prev), 0, 'prsCreated')).toEqual(part(40));
  });
  it('is stable: the same snapshot republished against itself is unchanged', () => {
    const once = publish(month({ prsCreated: obs(12) }));
    expect(publish(month({ prsCreated: obs(12) }), once)).toEqual(once);
  });
});

describe('F13 languages and bypass attempts', () => {
  it('drops tiny shares and floors the rest', () => {
    const d = base();
    d.languages = [
      { basis: 'repository-bytes', language: 'TypeScript', percent: 70.5 },
      { basis: 'repository-bytes', language: 'Python', percent: 0.7 },
      { basis: 'repository-bytes', language: 'Shell', percent: 1.4 },
    ];
    expect(publish(d).languages).toEqual([
      { basis: 'repository-bytes', language: 'TypeScript', percent: 70 },
      { basis: 'repository-bytes', language: 'Shell', percent: 1 },
    ]);
  });
  it('cannot be bypassed by status tricks, undefined entries or extra fields', () => {
    const d = base();
    d.periods[0].metrics = {
      prsCreated: { status: 'incomplete', value: 2 },
      issuesCreated: undefined,
    };
    expect(cell(publish(d), 0, 'prsCreated')).toEqual(SUP);
    const x = base();
    x.records = [{ ...record(), secret: 1 }];
    expect(codeOf(() => publish(x))).toBe('SCHEMA_INVALID');
    const y = base();
    y.records = [record({ periods: ['acme-internal-billing-repo'] })];
    expect(codeOf(() => publish(y))).toBe('SCHEMA_INVALID');
  });
});

describe('synthetic fixtures through the gate', () => {
  it('every named fixture is approved in preview mode and blocked as real publication', async () => {
    const { syntheticFixtures } = await import('@byetevinn/contracts/fixtures');
    for (const [name, d] of Object.entries(syntheticFixtures())) {
      expect(() => publish(d), name).not.toThrow();
      expect(
        codeOf(() => publishDataset(d, { authorized: true }, { previous: 'first-publication' })),
        name,
      ).toBe('SYNTHETIC_MISMATCH');
    }
  });
});
