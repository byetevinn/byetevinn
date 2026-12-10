import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { publishDataset } from '../../index.js';

const AUTH = { authorized: true };

function realDataset(periods: object[]) {
  const d: any = structuredClone(syntheticDataset());
  d.synthetic = false;
  d.dataScope = 'private-aggregates';
  d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
  d.generatedAt = '2026-04-10T15:00:00Z';
  d.periods = periods;
  d.records = [];
  d.languages = [];
  return d;
}

const obs = (value: number) => ({ status: 'observed', value });
const part = (value: number) => ({ status: 'partial', value });

const monthsOf = (year: number, overrides: Record<number, number>) =>
  Array.from({ length: 12 }, (_, i) => ({
    period: { granularity: 'month', month: `${year}-${String(i + 1).padStart(2, '0')}` },
    state: 'complete',
    metrics: {
      activeDays: obs(overrides[i + 1] ?? 10),
      longestStreak: obs((overrides[i + 1] ?? 10) >= 5 ? 6 : 2),
    },
  }));

describe('RN12: safe parent aggregate release & F1/F2 anti-differencing', () => {
  it('releases a year when >= 2 suppressed months have remainder >= minCount, blocks 1 month, < minCount, and non-additive streaks', () => {
    const d = realDataset([
      {
        period: { granularity: 'history', from: '2024-01-01' },
        state: 'partial',
        metrics: { activeDays: part(215), longestStreak: part(10) },
      },
      {
        period: { granularity: 'year', year: 2024 },
        state: 'complete',
        metrics: { activeDays: obs(105), longestStreak: obs(6) },
      },
      {
        period: { granularity: 'year', year: 2025 },
        state: 'complete',
        metrics: { activeDays: obs(114), longestStreak: obs(6) },
      },
      ...monthsOf(2024, { 1: 2, 2: 3 }), // sum = 5 >= 5 -> safe
      ...monthsOf(2025, { 1: 4 }), // single suppressed month -> unsafe
    ]);
    const out = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    const byKey = new Map(out.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2024 }))?.activeDays).toEqual(
      obs(105),
    );
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2025 }))?.activeDays?.status).toBe(
      'suppressed',
    );
    // Streaks are NOT exempt from overlap propagation.
    expect(
      byKey.get(JSON.stringify({ granularity: 'year', year: 2025 }))?.longestStreak?.status,
    ).toBe('suppressed');
    // History has only 1 suppressed year (2025) -> stays suppressed.
    expect(
      byKey.get(JSON.stringify({ granularity: 'history', from: '2024-01-01' }))?.activeDays?.status,
    ).toBe('suppressed');
  });

  it('blocks parent release when a custom/rolling window straddles a suppressed month or remainder < minCount', () => {
    const d = realDataset([
      {
        period: { granularity: 'year', year: 2024 },
        state: 'complete',
        metrics: { activeDays: obs(103) },
      },
      ...monthsOf(2024, { 1: 1, 2: 2 }), // sum = 3 < 5 -> unsafe
      {
        period: { granularity: 'year', year: 2025 },
        state: 'complete',
        metrics: { activeDays: obs(105) },
      },
      ...monthsOf(2025, { 1: 2, 2: 3 }), // sum = 5 >= 5, BUT straddled by custom window below
      {
        period: { granularity: 'custom', from: '2025-02-15', to: '2025-03-15' },
        state: 'complete',
        metrics: { activeDays: obs(12) },
      },
    ]);
    const out = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    const byKey = new Map(out.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2024 }))?.activeDays?.status).toBe(
      'suppressed',
    );
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2025 }))?.activeDays?.status).toBe(
      'suppressed',
    );
  });

  it('requires distinct contributors >= minCount for code-volume parent release', () => {
    const codeMonths = Array.from({ length: 12 }, (_, i) => ({
      period: { granularity: 'month', month: `2024-${String(i + 1).padStart(2, '0')}` },
      state: 'complete',
      metrics: { linesAdded: obs(100) },
    }));
    const d = realDataset([
      {
        period: { granularity: 'year', year: 2024 },
        state: 'complete',
        metrics: { linesAdded: obs(1200) },
      },
      ...codeMonths,
    ]);
    const contributors = new Map<string, number>([['year:2024|linesAdded', 50]]);
    for (let i = 1; i <= 12; i++) {
      const m = `month:2024-${String(i).padStart(2, '0')}|linesAdded`;
      contributors.set(m, i <= 2 ? 3 : 10); // 2 suppressed months with 3 + 3 = 6 >= 5 contributors
    }
    const safe = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
      evidence: { contributors },
    });
    expect(safe.periods[0]!.metrics.linesAdded).toEqual(obs(1200));

    // Without evidence, code-volume parent must stay suppressed (fail-closed).
    const noEv = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    expect(noEv.periods[0]!.metrics.linesAdded?.status).toBe('suppressed');
  });

  it('F2: re-evaluates ApprovedDataset when presented under a different/stricter policy or without explicit policy', () => {
    const d = realDataset([
      {
        period: { granularity: 'month', month: '2025-05' },
        state: 'complete',
        metrics: { commitsObserved: obs(3) },
      },
    ]);
    const approved = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(approved.periods[0]!.metrics.commitsObserved).toEqual(obs(3));
    // Re-presenting the ApprovedDataset without ownCountsAuthorized MUST suppress the count of 3.
    const restricted = publishDataset(approved, AUTH, {
      previous: approved,
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    expect(restricted.periods[0]!.metrics.commitsObserved?.status).toBe('suppressed');
    // Re-presenting the exact same ApprovedDataset WITHOUT explicit policy (default policy) MUST also suppress.
    const defaultPolicy = publishDataset(approved, AUTH, { previous: approved });
    expect(defaultPolicy.periods[0]!.metrics.commitsObserved?.status).toBe('suppressed');
  });

  it('F1.1: blocks parent release when combining current suppressed children with previously disclosed child reveals a small count', () => {
    const basePeriods = [
      {
        period: { granularity: 'year', year: 2026 },
        state: 'partial',
        metrics: { activeDays: part(23) },
      },
      {
        period: { granularity: 'month', month: '2026-01' },
        state: 'complete',
        metrics: { activeDays: obs(5) },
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
    const baseline = publishDataset(realDataset(basePeriods), AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    const baseByKey = new Map(baseline.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
    expect(
      baseByKey.get(JSON.stringify({ granularity: 'month', month: '2026-01' }))?.activeDays,
    ).toEqual(obs(5));
    expect(
      baseByKey.get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays?.status,
    ).toBe('suppressed');

    const next = publishDataset(
      realDataset([
        ...basePeriods,
        {
          period: { granularity: 'custom', from: '2026-01-01', to: '2026-01-05' },
          state: 'complete',
          metrics: { activeDays: obs(1) },
        },
      ]),
      AUTH,
      { previous: baseline, policy: { minCount: 5, ownCountsAuthorized: false } },
    );
    const nextByKey = new Map(next.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
    expect(
      nextByKey.get(JSON.stringify({ granularity: 'month', month: '2026-01' }))?.activeDays?.status,
    ).toBe('suppressed');
    expect(
      nextByKey.get(JSON.stringify({ granularity: 'year', year: 2026 }))?.activeDays?.status,
    ).toBe('suppressed');
  });

  it('F1.1: allows parent release across snapshots when >= 2 children were never disclosed in previous', () => {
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
    const prev = publishDataset(realDataset(periods), AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    const next = publishDataset(realDataset(periods), AUTH, {
      previous: prev,
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(next.periods[0]!.metrics.activeDays).toEqual(part(20));
  });

  it('suppresses activeDays instead of holding 0 when commitsObserved > 0', () => {
    const prev = publishDataset(
      realDataset([
        {
          period: { granularity: 'month', month: '2026-04' },
          state: 'partial',
          metrics: {
            activeDays: part(0),
            commitsObserved: part(0),
            avgCommitsPerActiveDay: { status: 'unavailable', value: null },
          },
        },
      ]),
      AUTH,
      { previous: 'first-publication', policy: { minCount: 5, ownCountsAuthorized: false } },
    );
    const next = realDataset([
      {
        period: { granularity: 'month', month: '2026-04' },
        state: 'partial',
        metrics: { activeDays: part(2), commitsObserved: part(4), avgCommitsPerActiveDay: part(2) },
      },
    ]);
    const out = publishDataset(next, AUTH, {
      previous: prev,
      policy: { minCount: 5, ownCountsAuthorized: false },
    });
    expect(out.periods[0]!.metrics.activeDays).toEqual({ status: 'suppressed', value: null });
    expect(out.periods[0]!.metrics.commitsObserved).toEqual(part(0));
    expect(out.periods[0]!.metrics.avgCommitsPerActiveDay).toEqual({
      status: 'suppressed',
      value: null,
    });
    const ownOut = publishDataset(next, AUTH, {
      previous: prev,
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(ownOut.periods[0]!.metrics.activeDays).toEqual(part(2));
    expect(ownOut.periods[0]!.metrics.commitsObserved).toEqual(part(4));
    expect(ownOut.periods[0]!.metrics.avgCommitsPerActiveDay).toEqual(part(2));
  });
});
