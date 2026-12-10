import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { publishDataset, type DisclosedHistory } from '../../index.js';

const AUTH = { authorized: true };
const POLICY = { minCount: 5, ownCountsAuthorized: false } as const;

function realDataset(periods: object[], records: object[] = []) {
  const d: any = structuredClone(syntheticDataset());
  d.synthetic = false;
  d.dataScope = 'private-aggregates';
  d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
  d.generatedAt = '2026-04-10T15:00:00Z';
  d.periods = periods;
  d.records = records;
  d.languages = [];
  return d;
}

const obs = (value: number) => ({ status: 'observed', value });
const part = (value: number) => ({ status: 'partial', value });

function byPeriod(out: ReturnType<typeof publishDataset>) {
  return new Map(out.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
}

describe('F1.2: accumulated disclosure history & fail-closed parent safety', () => {
  const basePeriods = [
    {
      period: { granularity: 'year', year: 2026 },
      state: 'partial',
      metrics: {
        activeDays: part(23),
        commitsObserved: part(40),
        avgCommitsPerActiveDay: part(1.74),
      },
    },
    {
      period: { granularity: 'month', month: '2026-01' },
      state: 'complete',
      metrics: { activeDays: obs(5), commitsObserved: obs(10), avgCommitsPerActiveDay: obs(2) },
    },
    {
      period: { granularity: 'month', month: '2026-02' },
      state: 'complete',
      metrics: { activeDays: obs(3), commitsObserved: obs(6), avgCommitsPerActiveDay: obs(2) },
    },
    {
      period: { granularity: 'month', month: '2026-03' },
      state: 'complete',
      metrics: { activeDays: obs(10), commitsObserved: obs(16), avgCommitsPerActiveDay: obs(1.6) },
    },
    {
      period: { granularity: 'month', month: '2026-04' },
      state: 'partial',
      metrics: { activeDays: part(5), commitsObserved: part(8), avgCommitsPerActiveDay: part(1.6) },
    },
  ];

  const customJan = {
    period: { granularity: 'custom', from: '2026-01-01', to: '2026-01-05' },
    state: 'complete',
    metrics: { activeDays: obs(1), commitsObserved: obs(2), avgCommitsPerActiveDay: obs(2) },
  };

  it('blocks A -> B -> C parent release both with accumulated history and without history (fail-closed)', () => {
    const snapA = publishDataset(realDataset(basePeriods), AUTH, {
      previous: 'first-publication',
      policy: POLICY,
    });
    expect(
      byPeriod(snapA).get(JSON.stringify({ granularity: 'month', month: '2026-01' }))?.activeDays,
    ).toEqual(obs(5));
    expect(
      byPeriod(snapA).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays?.status,
    ).toBe('suppressed');

    const historyAfterA: DisclosedHistory = {
      complete: true,
      periods: [
        {
          key: 'month:2026-01',
          start: '2026-01-01',
          end: '2026-01-31',
          metrics: ['activeDays', 'commitsObserved', 'avgCommitsPerActiveDay'],
        },
        {
          key: 'month:2026-03',
          start: '2026-03-01',
          end: '2026-03-31',
          metrics: ['activeDays', 'commitsObserved', 'avgCommitsPerActiveDay'],
        },
        {
          key: 'month:2026-04',
          start: '2026-04-01',
          end: '2026-04-10',
          metrics: ['activeDays', 'commitsObserved', 'avgCommitsPerActiveDay'],
        },
      ],
    };

    const snapB = publishDataset(realDataset([...basePeriods, customJan]), AUTH, {
      previous: snapA,
      policy: POLICY,
      evidence: { disclosedHistory: historyAfterA },
    });
    expect(
      byPeriod(snapB).get(JSON.stringify({ granularity: 'month', month: '2026-01' }))?.activeDays
        ?.status,
    ).toBe('suppressed');
    expect(
      byPeriod(snapB).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays?.status,
    ).toBe('suppressed');

    // C with complete accumulated history: jan was disclosed in A, so year=23 MUST stay suppressed.
    const snapCWithHist = publishDataset(realDataset([...basePeriods, customJan]), AUTH, {
      previous: snapB,
      policy: POLICY,
      evidence: { disclosedHistory: historyAfterA },
    });
    expect(
      byPeriod(snapCWithHist).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays
        ?.status,
    ).toBe('suppressed');
    // Derived metric avgCommitsPerActiveDay must also remain suppressed when activeDays is suppressed.
    expect(
      byPeriod(snapCWithHist).get(JSON.stringify({ granularity: 'year', year: 2026 }))
        ?.avgCommitsPerActiveDay?.status,
    ).toBe('suppressed');

    // C WITHOUT disclosedHistory: fail-closed blocks new parent release too.
    const snapCNoHist = publishDataset(realDataset([...basePeriods, customJan]), AUTH, {
      previous: snapB,
      policy: POLICY,
    });
    expect(
      byPeriod(snapCNoHist).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays
        ?.status,
    ).toBe('suppressed');
  });

  it('blocks across variable-length sequences (A -> B -> C -> D -> E) and dropped straddling custom windows', () => {
    const safePeriods = [
      {
        period: { granularity: 'year', year: 2025 },
        state: 'complete',
        metrics: { activeDays: obs(25) },
      },
      {
        period: { granularity: 'month', month: '2025-01' },
        state: 'complete',
        metrics: { activeDays: obs(2) },
      },
      {
        period: { granularity: 'month', month: '2025-02' },
        state: 'complete',
        metrics: { activeDays: obs(3) },
      },
      ...Array.from({ length: 10 }, (_, i) => ({
        period: { granularity: 'month', month: `2025-${String(i + 3).padStart(2, '0')}` },
        state: 'complete',
        metrics: { activeDays: obs(2) },
      })),
    ];
    // Suppose in snapshot 1, a custom window 2025-01-15..2025-02-15 was disclosed, then dropped later.
    const histWithOldCustom: DisclosedHistory = {
      complete: true,
      periods: [
        {
          key: 'custom:2025-01-15..2025-02-15',
          start: '2025-01-15',
          end: '2025-02-15',
          metrics: ['activeDays'],
        },
      ],
    };
    const out = publishDataset(realDataset(safePeriods), AUTH, {
      previous: 'first-publication',
      policy: POLICY,
      evidence: { disclosedHistory: histWithOldCustom },
    });
    expect(
      byPeriod(out).get(JSON.stringify({ granularity: 'year', year: 2025 }))?.activeDays?.status,
    ).toBe('suppressed');
  });

  it('blocks on incomplete/corrupted history or invalidated previous, while preserving provably safe aggregates', () => {
    const periods = [
      {
        period: { granularity: 'year', year: 2026 },
        state: 'partial',
        metrics: { activeDays: part(20) },
      },
      {
        period: { granularity: 'month', month: '2026-01' },
        state: 'complete',
        metrics: { activeDays: obs(2) },
      },
      {
        period: { granularity: 'month', month: '2026-02' },
        state: 'complete',
        metrics: { activeDays: obs(3) },
      },
      {
        period: { granularity: 'month', month: '2026-03' },
        state: 'complete',
        metrics: { activeDays: obs(10) },
      },
      {
        period: { granularity: 'month', month: '2026-04' },
        state: 'partial',
        metrics: { activeDays: part(5) },
      },
    ];
    const snap1 = publishDataset(realDataset(periods), AUTH, {
      previous: 'first-publication',
      policy: POLICY,
    });
    expect(
      byPeriod(snap1).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays,
    ).toEqual(part(20));

    // Invalidated previous without complete history blocks parent release, preserves safe months.
    const inv = publishDataset(realDataset(periods), AUTH, {
      previous: 'invalidated',
      policy: POLICY,
    });
    expect(
      byPeriod(inv).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays?.status,
    ).toBe('suppressed');
    expect(
      byPeriod(inv).get(JSON.stringify({ granularity: 'month', month: '2026-03' }))?.activeDays,
    ).toEqual(obs(10));

    // Corrupted/incomplete disclosedHistory (claims complete: true, but omits month:2026-03 disclosed in snap1)
    // when apr grows by 6 (year=26, delta >= minCount) -> blocks new year value!
    const grown = periods.map((p) =>
      p.period.granularity === 'month' && p.period.month === '2026-04'
        ? { ...p, metrics: { activeDays: part(11) } }
        : p.period.granularity === 'year'
          ? { ...p, metrics: { activeDays: part(26) } }
          : p,
    );
    const corrupted = publishDataset(realDataset(grown), AUTH, {
      previous: snap1,
      policy: POLICY,
      evidence: {
        disclosedHistory: {
          complete: true,
          periods: [], // missing 2026-03 and 2026-04 from snap1!
        },
      },
    });
    expect(
      byPeriod(corrupted).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays
        ?.status,
    ).toBe('suppressed');

    // Valid complete disclosedHistory allows safe parent growth (jan=2, feb=3 never disclosed -> sum=5 >= 5).
    const validHist: DisclosedHistory = {
      complete: true,
      periods: [
        { key: 'year:2026', start: '2026-01-01', end: '2026-04-10', metrics: ['activeDays'] },
        { key: 'month:2026-03', start: '2026-03-01', end: '2026-03-31', metrics: ['activeDays'] },
        { key: 'month:2026-04', start: '2026-04-01', end: '2026-04-10', metrics: ['activeDays'] },
      ],
    };
    const safeGrown = publishDataset(realDataset(grown), AUTH, {
      previous: snap1,
      policy: POLICY,
      evidence: { disclosedHistory: validHist },
    });
    expect(
      byPeriod(safeGrown).get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays,
    ).toEqual(part(26));
  });

  it('suppresses records pointing to periods hidden by anti-differencing', () => {
    const periodsWithRecord = [
      ...basePeriods.map((p) =>
        p.period.granularity === 'month' && p.period.month === '2026-01'
          ? { ...p, metrics: { ...p.metrics, commitsObserved: obs(16) } }
          : p,
      ),
      customJan,
    ];
    const records = [
      {
        metric: 'commitsObserved',
        window: { kind: 'history' },
        granularity: 'month',
        status: 'observed',
        value: 16,
        periods: ['2026-01'],
        tieCount: 1,
        coverage: { from: '2026-01-01', to: '2026-04-10', complete: true },
      },
    ];
    const out = publishDataset(realDataset(periodsWithRecord, records), AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5 },
    });
    expect(out.records[0]!.status).toBe('suppressed');
    expect(out.records[0]!.value).toBeNull();
  });
});
