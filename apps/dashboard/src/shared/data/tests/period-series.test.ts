import { describe, expect, it } from 'vitest';
import { addDays, type PublicDataset } from '@byetevinn/contracts';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { idealGranularity, periodSeries, weekStart } from '../period-series.js';

type Rec = PublicDataset['periods'][number];

const day = (date: string, value: number | null, status = 'observed'): Rec =>
  ({
    period: { granularity: 'day', date },
    state: 'complete',
    metrics: { prsCreated: { status: value === null ? 'unavailable' : status, value } },
  }) as Rec;

function dayRange(from: string, n: number, value = 1): Rec[] {
  return Array.from({ length: n }, (_, i) => day(addDays(from, i), value));
}

const ds = (
  periods: Rec[],
  generatedAt = '2026-03-10T15:00:00Z',
  dailyOk = true,
): PublicDataset => ({
  ...syntheticDataset(),
  generatedAt,
  granularity: {
    day: dailyOk ? 'available' : 'unavailable',
    month: 'available',
    year: 'available',
  },
  periods,
});

describe('idealGranularity', () => {
  const iv = (days: number) => ({ start: '2026-01-01', end: addDays('2026-01-01', days - 1) });
  it('follows the period: day, week, month, year', () => {
    expect(idealGranularity('7d', iv(7))).toBe('day');
    expect(idealGranularity('30d', iv(30))).toBe('day');
    expect(idealGranularity('month:2026-02', iv(28))).toBe('day');
    expect(idealGranularity('90d', iv(90))).toBe('week');
    expect(idealGranularity('365d', iv(365))).toBe('month');
    expect(idealGranularity('year:2025', iv(365))).toBe('month');
    expect(idealGranularity('history', iv(600))).toBe('month');
    expect(idealGranularity('history', iv(1833))).toBe('year');
    expect(idealGranularity('custom:a..b', iv(10))).toBe('day');
    expect(idealGranularity('custom:a..b', iv(100))).toBe('week');
    expect(idealGranularity('custom:a..b', iv(400))).toBe('month');
  });
});

describe('weekStart', () => {
  it('is the Monday of the week (Sunday belongs to the week that ends on it)', () => {
    expect(weekStart('2026-03-09')).toBe('2026-03-09');
    expect(weekStart('2026-03-15')).toBe('2026-03-09');
    expect(weekStart('2026-03-16')).toBe('2026-03-16');
  });
});

describe('periodSeries', () => {
  const data = ds(dayRange('2026-01-01', 69)); // through 2026-03-10

  it('daily periods keep exactly the days inside the interval, no more', () => {
    const s = periodSeries(data, 'prsCreated', { start: '2026-03-04', end: '2026-03-10' }, '7d');
    expect(s.granularity).toBe('day');
    expect(s.points.map((p) => p.label)).toEqual([
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    expect(s.coverage).toBe('exact');
  });

  it('90 days become weekly buckets whose sum equals the daily sum, edge weeks clipped', () => {
    const iv = { start: '2026-01-07', end: '2026-03-10' }; // starts on a Wednesday
    const weekly = periodSeries(data, 'prsCreated', iv, '90d');
    const daily = periodSeries(data, 'prsCreated', iv, '30d');
    expect(weekly.granularity).toBe('week');
    expect(weekly.points[0]!.label).toBe('2026-01-07'); // clipped, not 2026-01-05
    expect(weekly.points[0]!.value).toBe(5); // Wed..Sun
    const total = (pts: { value: number | null }[]) => pts.reduce((a, p) => a + (p.value ?? 0), 0);
    expect(total(weekly.points)).toBe(total(daily.points));
    expect(weekly.points.every((p) => p.state === 'complete')).toBe(true);
  });

  it('a week with a missing day is partial; one with only gaps is n/a, never zero', () => {
    const periods = dayRange('2026-02-02', 14).filter(
      (d) => d.period.granularity === 'day' && d.period.date !== '2026-02-04',
    );
    const gaps = periods.map((d) =>
      d.period.granularity === 'day' && d.period.date >= '2026-02-09'
        ? day(d.period.date, null)
        : d,
    );
    const s = periodSeries(
      ds(gaps),
      'prsCreated',
      { start: '2026-02-02', end: '2026-02-15' },
      '90d',
    );
    expect(s.granularity).toBe('week');
    expect(s.points[0]).toMatchObject({ value: 6, metricStatus: 'partial', state: 'partial' });
    expect(s.points[1]).toMatchObject({ value: null, metricStatus: 'unavailable' });
  });

  it('leap year: February 2028 has 29 daily points', () => {
    const s = periodSeries(
      ds(dayRange('2028-01-01', 90), '2028-03-31T12:00:00Z'),
      'prsCreated',
      { start: '2028-02-01', end: '2028-02-29' },
      'month:2028-02',
    );
    expect(s.points).toHaveLength(29);
    expect(s.points.at(-1)!.label).toBe('2028-02-29');
  });

  it('without published daily cells it falls back to months and says so', () => {
    const months = ['2026-01', '2026-02'].map(
      (m) =>
        ({
          period: { granularity: 'month', month: m },
          state: 'complete',
          metrics: { prsCreated: { status: 'observed', value: 5 } },
        }) as Rec,
    );
    const s = periodSeries(
      ds(months, '2026-03-10T15:00:00Z', false),
      'prsCreated',
      { start: '2026-01-01', end: '2026-02-28' },
      '30d',
    );
    expect(s.granularity).toBe('month');
    expect(s.fallback).toBe(true);
    expect(s.points).toHaveLength(2);
  });

  it('months crossing the boundary are excluded, never pro-rated', () => {
    const months = ['2026-01', '2026-02', '2026-03'].map(
      (m) =>
        ({
          period: { granularity: 'month', month: m },
          state: 'complete',
          metrics: { prsCreated: { status: 'observed', value: 5 } },
        }) as Rec,
    );
    const s = periodSeries(
      ds(months),
      'prsCreated',
      { start: '2026-01-15', end: '2026-03-05' },
      '365d',
    );
    expect(s.points.map((p) => p.label)).toEqual(['2026-02']);
    expect(s.coverage).toBe('partial');
  });

  it('no interval or no cell inside gives an empty series', () => {
    expect(periodSeries(data, 'prsCreated', null, '30d').points).toEqual([]);
    expect(
      periodSeries(data, 'prsCreated', { start: '2020-01-01', end: '2020-01-31' }, '30d').points,
    ).toEqual([]);
  });
});
