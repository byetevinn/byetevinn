import { describe, expect, it } from 'vitest';
import type { MetricValue, PublicDataset } from '@byetevinn/contracts';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';
import { parseUrlState, serializeUrlState } from '../../../app/providers/AppContext.js';
import type { UrlFilterState } from '../../../app/providers/AppContext.js';
import { groupEligibility } from '../../../shared/data/metric-groups.js';
import { buildCsvExport, buildJsonExport } from '../../export/export-utils.js';
import { buildMultiComparison, buildSelectionSeries } from '../multi-comparison.js';

const base = (patch: Partial<UrlFilterState>): UrlFilterState =>
  ({ ...parseUrlState(''), area: 'activity', granularity: 'day', ...patch }) as UrlFilterState;

const AB = {
  compare: 'periods',
  af: '2026-01-29',
  at: '2026-02-04',
  bf: '2026-01-22',
  bt: '2026-01-28',
} as const;
const four = ['commitsObserved', 'prsCreated', 'issuesCreated', 'reviewsSubmitted'] as const;

describe('metric grouping rules (#162)', () => {
  it('allows only compatible discrete events', () => {
    expect(groupEligibility([...four]).ok).toBe(true);
    expect(groupEligibility(['commitsObserved']).reason).toBe('single');
    expect(groupEligibility(['officialContributions', 'commitsObserved']).reason).toBe(
      'official_mixed',
    );
    expect(groupEligibility(['prsCreated', 'prsMergedAuthored']).reason).toBe('mixed_units');
    expect(groupEligibility(['rawVolume', 'adjustedVolume']).reason).toBe('overlapping_states');
    expect(groupEligibility(['linesAdded', 'commitsObserved']).reason).toBe('mixed_units');
    expect(groupEligibility(['mergeRate', 'commitsObserved']).reason).toBe('not_additive');
  });
});

describe('multi-series comparison (#162)', () => {
  const d = visualPreviewDataset();

  it('grouped events add exactly the four components and keep real dates per side', () => {
    const f = base({ ...AB, metric: 'commitsObserved', metrics: [...four], cmode: 'grouped' });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('grouped');
    const s = m.groups[0]!.series[0]!;
    expect(s.id).toBe('events');
    const parts = four.map(
      (id) =>
        buildMultiComparison(d, { ...f, metric: id, metrics: [] }, 'day')!.groups[0]!.series[0]!,
    );
    const total = (side: 'a' | 'b') =>
      parts.reduce((x, p) => x + (p.model.outcome[side].total ?? 0), 0);
    // reviews are unavailable in part of the fixture: grouped total must then be null, never a partial sum
    const allKnown = parts.every((p) => p.model.outcome.a.total !== null);
    expect(s.model.outcome.a.total).toBe(allKnown ? total('a') : null);
    expect(s.model.rows[0]!.a?.label).toBe('2026-01-29');
    expect(s.model.rows[0]!.b?.label).toBe('2026-01-22');
  });

  it('separate mode: one series per metric, split by unit (never a shared axis)', () => {
    const f = base({
      ...AB,
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'linesAdded'],
      cmode: 'separate',
    });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('separate');
    expect(m.groups.map((g) => g.unit)).toEqual(['commits', 'lines']);
  });

  it('forces separate with an explicit reason when the selection is not eligible', () => {
    const f = base({
      ...AB,
      metric: 'officialContributions',
      metrics: ['officialContributions', 'commitsObserved'],
      cmode: 'grouped',
    });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('separate');
    expect(m.blocked).toBe('official_mixed');
  });

  it('a gap in any component leaves the grouped point null (no silent partial sum)', () => {
    const gap = structuredClone(d) as PublicDataset;
    const day = gap.periods.find(
      (p) => p.period.granularity === 'day' && p.period.date === '2026-01-30',
    )!;
    day.metrics.prsCreated = { status: 'suppressed', value: null } as MetricValue;
    const f = base({
      ...AB,
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'prsCreated'],
      cmode: 'grouped',
    });
    const s = buildMultiComparison(gap, f, 'day')!.groups[0]!.series[0]!;
    expect(s.model.rows[1]!.a?.value).toBeNull();
    expect(s.model.outcome.a.total).toBeNull();
  });

  it('selection without A/B: grouped series matches the per-metric sums point by point', () => {
    const f = base({
      range: '30d',
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'issuesCreated'],
      cmode: 'grouped',
    });
    const sel = buildSelectionSeries(d, f)!;
    expect(sel.series).toHaveLength(1);
    expect(sel.series[0]!.id).toBe('events');
    const sep = buildSelectionSeries(d, { ...f, cmode: 'separate' })!;
    expect(sep.series.map((s) => s.id)).toEqual(['commitsObserved', 'issuesCreated']);
    sel.series[0]!.points.forEach((p, i) => {
      const a = sep.series[0]!.points[i]!.value!;
      const b = sep.series[1]!.points[i]!.value!;
      expect(p.value).toBe(a + b);
    });
  });

  it('today × yesterday: the open day is observed but never compared as complete', () => {
    const f = base({ compare: 'today', metric: 'commitsObserved' });
    const m = buildMultiComparison(d, f, 'day')!;
    const model = m.groups[0]!.series[0]!.model;
    expect(model.outcome.result.comparable).toBe(false);
    expect(model.summary.totalRatioPercent).toBeNull();
  });

  it('7×7 uses complete days ending yesterday (reference date in BRT)', () => {
    const f = base({ compare: 'last7', metric: 'commitsObserved' });
    const o = buildMultiComparison(d, f, 'day')!.groups[0]!.series[0]!.model.outcome;
    expect(o.a.interval).toEqual({ start: '2026-01-29', end: '2026-02-04' });
    expect(o.b.interval).toEqual({ start: '2026-01-22', end: '2026-01-28' });
  });
});

describe('URL state (#162)', () => {
  it('keeps legacy links and round-trips the multi-selection', () => {
    expect(parseUrlState('?metric=prsCreated').metrics).toEqual([]);
    expect(parseUrlState('?compare=periods&af=2026-01-01').compare).toBe('none');
    const s = parseUrlState('?metrics=prsCreated,commitsObserved,prsCreated,bogus&cmode=separate');
    expect(s.metrics).toEqual(['prsCreated', 'commitsObserved']);
    expect(s.metric).toBe('prsCreated');
    expect(s.cmode).toBe('separate');
    expect(parseUrlState(serializeUrlState(s))).toMatchObject({
      metrics: s.metrics,
      cmode: 'separate',
    });
    expect(parseUrlState('?metrics=bogus').metrics).toEqual([]);
    expect(parseUrlState('?compare=last7').compare).toBe('last7');
  });
});

describe('export parity (#162)', () => {
  const d = visualPreviewDataset();
  it('JSON and CSV carry the same series, units, real dates and grouped label', () => {
    const f = base({
      ...AB,
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'prsCreated'],
      cmode: 'grouped',
    });
    const json = buildJsonExport(d, f);
    expect(json.exportSchemaVersion).toBe('2.4.0');
    const s = json.comparisonSeries![0]!;
    expect(s.id).toBe('events');
    expect(s.unit).toBe('events');
    expect(s.points[0]!.a.date).toBe('2026-01-29');
    expect(s.points[0]!.b.date).toBe('2026-01-22');
    const csv = buildCsvExport(d, f).trim().split('\n');
    expect(csv.filter((l) => l.startsWith('comparison_series,'))).toHaveLength(1);
    expect(csv.filter((l) => l.startsWith('comparison_point,'))).toHaveLength(s.points.length);
    expect(csv.every((l) => !/privateRepo|token/i.test(l))).toBe(true);
  });
});

describe('grouped mode with an entirely unavailable component (B11 root cause)', () => {
  const noReviews = (() => {
    const x = structuredClone(visualPreviewDataset()) as PublicDataset;
    for (const p of x.periods) p.metrics.reviewsSubmitted = { status: 'unavailable', value: null };
    return x;
  })();
  const f = base({
    range: 'history',
    granularity: 'month',
    metric: 'commitsObserved',
    metrics: [...four],
    cmode: 'grouped',
  });

  it('groups the published components, lists the unavailable one and never sums it as zero', () => {
    const g = buildSelectionSeries(noReviews, f)!;
    expect(g.mode).toBe('grouped');
    expect(g.unavailable).toEqual(['reviewsSubmitted']);
    expect(g.series[0]!.metrics).toEqual(['commitsObserved', 'prsCreated', 'issuesCreated']);
    const sep = buildSelectionSeries(noReviews, { ...f, cmode: 'separate' })!;
    const part = (id: string, i: number) => sep.series.find((s) => s.id === id)!.points[i]!.value!;
    g.series[0]!.points.slice(0, 5).forEach((p, i) => {
      expect(p.value).toBe(
        part('commitsObserved', i) + part('prsCreated', i) + part('issuesCreated', i),
      );
    });
  });

  it('falls back to separate with a reason when fewer than two components have values', () => {
    const only = { ...f, metrics: ['commitsObserved', 'reviewsSubmitted'] as typeof f.metrics };
    const g = buildSelectionSeries(noReviews, only)!;
    expect(g.mode).toBe('separate');
    expect(g.blocked).toBe('unavailable');
  });

  it('A/B grouped keeps one series with the same exclusion', () => {
    const ab = { ...f, ...AB, granularity: 'day' as const };
    const m = buildMultiComparison(noReviews, ab, 'day')!;
    expect(m.mode).toBe('grouped');
    expect(m.unavailable).toEqual(['reviewsSubmitted']);
    expect(m.groups[0]!.series[0]!.metrics).toHaveLength(3);
  });
});
