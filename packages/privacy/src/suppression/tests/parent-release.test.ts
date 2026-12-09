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

describe('RN12: safe parent aggregate release & non-additive streaks', () => {
  it('releases a year when >= 2 suppressed months have combined remainder >= minCount, and blocks 1 suppressed month', () => {
    const months2024 = [
      {
        period: { granularity: 'month', month: '2024-01' },
        state: 'complete',
        metrics: { activeDays: obs(2), longestStreak: obs(2) },
      },
      {
        period: { granularity: 'month', month: '2024-02' },
        state: 'complete',
        metrics: { activeDays: obs(3), longestStreak: obs(3) },
      },
      ...Array.from({ length: 10 }, (_, i) => ({
        period: { granularity: 'month', month: `2024-${String(i + 3).padStart(2, '0')}` },
        state: 'complete',
        metrics: { activeDays: obs(10), longestStreak: obs(6) },
      })),
    ];
    const months2025 = [
      {
        period: { granularity: 'month', month: '2025-01' },
        state: 'complete',
        metrics: { activeDays: obs(4), longestStreak: obs(4) },
      },
      ...Array.from({ length: 11 }, (_, i) => ({
        period: { granularity: 'month', month: `2025-${String(i + 2).padStart(2, '0')}` },
        state: 'complete',
        metrics: { activeDays: obs(10), longestStreak: obs(6) },
      })),
    ];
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
      ...months2024,
      ...months2025,
    ]);
    const out = publishDataset(d, AUTH, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    const byKey = new Map(out.periods.map((p) => [JSON.stringify(p.period), p.metrics]));
    // 2024 has 2 suppressed months (2 + 3 = 5 >= 5) -> year:2024 is safe to publish.
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2024 }))?.activeDays).toEqual(
      obs(105),
    );
    // 2025 has only 1 suppressed month (4) -> year:2025 MUST stay suppressed (exact differencing risk).
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2025 }))?.activeDays?.status).toBe(
      'suppressed',
    );
    // Non-additive longestStreak is not suppressed by overlap with small months.
    expect(byKey.get(JSON.stringify({ granularity: 'year', year: 2025 }))?.longestStreak).toEqual(
      obs(6),
    );
    // History has only 1 suppressed year (2025) -> history activeDays MUST stay suppressed.
    expect(
      byKey.get(JSON.stringify({ granularity: 'history', from: '2024-01-01' }))?.activeDays?.status,
    ).toBe('suppressed');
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
      { previous: 'first-publication', policy: { minCount: 5, ownCountsAuthorized: true } },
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
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(out.periods[0]!.metrics.activeDays).toEqual({ status: 'suppressed', value: null });
    expect(out.periods[0]!.metrics.commitsObserved).toEqual(part(4));
    expect(out.periods[0]!.metrics.avgCommitsPerActiveDay).toEqual({
      status: 'suppressed',
      value: null,
    });
  });
});
