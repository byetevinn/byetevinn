import { describe, expect, it } from 'vitest';
import type { MetricValue, PublicDataset } from '@byetevinn/contracts';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';
import { parseUrlState, serializeUrlState } from '../../../app/providers/AppContext.js';
import type { UrlFilterState } from '../../../app/providers/AppContext.js';
import { layoutGroups, panelOf } from '../../../shared/data/metric-groups.js';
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
const ALL15 = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'reviewsSubmitted',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
] as const;
const pairs = [
  ['prsCreated', 'prsMergedAuthored'],
  ['linesAdded', 'linesRemoved'],
  ['officialContributions', 'commitsObserved'],
  ['commitsObserved', 'prsCreated', 'issuesCreated', 'reviewsSubmitted'],
] as const;

describe('visual grouping layout (#162, B13): grouping is never arithmetic', () => {
  const items = ALL15.map((id) => ({ id }));
  it('separate: exactly one chart per metric, for any selection', () => {
    expect(layoutGroups(items, 'separate').map((g) => g.items.length)).toEqual(ALL15.map(() => 1));
  });
  it('grouped: the four combinations that used to be blocked share one chart', () => {
    for (const ids of pairs) {
      const g = layoutGroups(
        ids.map((id) => ({ id })),
        'grouped',
      );
      expect(g, ids.join('+')).toHaveLength(1);
      expect(g[0]!.items.map((i) => i.id)).toEqual([...ids]);
    }
  });
  it('grouped with all 15 metrics: every metric appears once, in readable scale families', () => {
    const g = layoutGroups(items, 'grouped');
    expect(g.flatMap((x) => x.items.map((i) => i.id)).sort()).toEqual([...ALL15].sort());
    // 10 count metrics and 7 line metrics exceed the legibility limit and split by finer scale family
    expect(g.map((x) => x.panel)).toEqual([
      'activity',
      'pull_requests',
      'issues',
      'lines_changes',
      'lines_volume',
    ]);
    expect(Math.max(...g.map((x) => x.items.length))).toBeLessThanOrEqual(4);
  });
  it('magnitudes stay apart: lines never share a chart with counts of commits', () => {
    expect(panelOf('linesAdded')).not.toBe(panelOf('commitsObserved'));
    expect(panelOf('officialContributions')).toBe(panelOf('commitsObserved'));
  });
});

describe('multi-series comparison (#162, B13)', () => {
  const d = visualPreviewDataset();

  it('grouped A/B keeps one individual series per metric with real dates per side and no sum', () => {
    const f = base({ ...AB, metric: 'commitsObserved', metrics: [...four], cmode: 'grouped' });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('grouped');
    expect(m.groups).toHaveLength(1);
    const series = m.groups[0]!.items;
    expect(series.map((s) => s.id)).toEqual([...four]);
    for (const s of series) {
      const alone = buildMultiComparison(d, { ...f, metric: s.id, metrics: [] }, 'day')!.groups[0]!
        .items[0]!;
      expect(s.model.outcome.a.total).toBe(alone.model.outcome.a.total);
      expect(s.model.outcome.b.total).toBe(alone.model.outcome.b.total);
      expect(s.model.rows[0]!.a?.label).toBe('2026-01-29');
      expect(s.model.rows[0]!.b?.label).toBe('2026-01-22');
    }
  });

  it('separate A/B: one chart per metric, even for the same unit', () => {
    const f = base({
      ...AB,
      metric: 'prsCreated',
      metrics: ['prsCreated', 'prsMergedAuthored', 'linesAdded'],
      cmode: 'separate',
    });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('separate');
    expect(m.groups.map((g) => g.items.map((i) => i.id))).toEqual([
      ['prsCreated'],
      ['prsMergedAuthored'],
      ['linesAdded'],
    ]);
  });

  it('a previously blocked grouped selection is honoured, never forced to separate', () => {
    const f = base({
      ...AB,
      metric: 'officialContributions',
      metrics: ['officialContributions', 'commitsObserved'],
      cmode: 'grouped',
    });
    const m = buildMultiComparison(d, f, 'day')!;
    expect(m.mode).toBe('grouped');
    expect(m.groups).toHaveLength(1);
  });

  it('a gap in one metric stays a gap in that series only; the others are untouched', () => {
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
    const [commits, prs] = buildMultiComparison(gap, f, 'day')!.groups[0]!.items;
    expect(prs!.model.rows[1]!.a?.value).toBeNull();
    expect(prs!.model.outcome.a.total).toBeNull();
    expect(commits!.model.rows[1]!.a?.value).not.toBeNull();
  });

  it('selection without A/B: individual series, identical in grouped and separate', () => {
    const f = base({
      range: '30d',
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'issuesCreated'],
      cmode: 'grouped',
    });
    const grouped = buildSelectionSeries(d, f)!;
    expect(grouped.groups).toHaveLength(1);
    const sep = buildSelectionSeries(d, { ...f, cmode: 'separate' })!;
    expect(sep.groups).toHaveLength(2);
    grouped.groups[0]!.items.forEach((s, i) => {
      expect(s.points).toEqual(sep.groups[i]!.items[0]!.points);
    });
  });

  it('all 15 metrics build in both modes, daily and monthly, with and without A/B', () => {
    for (const cmode of ['grouped', 'separate'] as const) {
      for (const gran of ['day', 'month'] as const) {
        const f = base({ metric: ALL15[0], metrics: [...ALL15], cmode, range: 'history' });
        const sel = buildSelectionSeries(d, { ...f, granularity: gran })!;
        expect(sel.groups.flatMap((g) => g.items)).toHaveLength(15);
      }
      const ab = buildMultiComparison(
        d,
        base({ ...AB, metric: ALL15[0], metrics: [...ALL15], cmode }),
        'day',
      )!;
      expect(ab.groups.flatMap((g) => g.items)).toHaveLength(15);
    }
  });

  it('today × yesterday: the open day is observed but never compared as complete', () => {
    const f = base({ compare: 'today', metric: 'commitsObserved' });
    const model = buildMultiComparison(d, f, 'day')!.groups[0]!.items[0]!.model;
    expect(model.outcome.result.comparable).toBe(false);
    expect(model.summary.totalRatioPercent).toBeNull();
  });

  it('7×7 uses complete days ending yesterday (reference date in BRT)', () => {
    const f = base({ compare: 'last7', metric: 'commitsObserved' });
    const o = buildMultiComparison(d, f, 'day')!.groups[0]!.items[0]!.model.outcome;
    expect(o.a.interval).toEqual({ start: '2026-01-29', end: '2026-02-04' });
    expect(o.b.interval).toEqual({ start: '2026-01-22', end: '2026-01-28' });
  });
});

describe('URL state (#162)', () => {
  it('keeps legacy links (cmode=grouped is now the visual layout) and round-trips the selection', () => {
    expect(parseUrlState('?metric=prsCreated').metrics).toEqual([]);
    expect(parseUrlState('?compare=periods&af=2026-01-01').compare).toBe('none');
    expect(parseUrlState('?metrics=prsCreated,commitsObserved&cmode=grouped').cmode).toBe(
      'grouped',
    );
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

describe('export parity (#162, schema 2.5.0)', () => {
  const d = visualPreviewDataset();
  it('JSON and CSV carry one individual series per metric, with units and real dates, and no combined series', () => {
    const f = base({
      ...AB,
      metric: 'commitsObserved',
      metrics: ['commitsObserved', 'prsCreated'],
      cmode: 'grouped',
    });
    const json = buildJsonExport(d, f);
    expect(json.exportSchemaVersion).toBe('2.5.0');
    expect(json.comparisonSeries!.map((s) => s.id)).toEqual(['commitsObserved', 'prsCreated']);
    expect(
      json.comparisonSeries!.every((s) => s.mode === 'grouped' && s.metrics.length === 1),
    ).toBe(true);
    const s = json.comparisonSeries![0]!;
    expect(s.unit).toBe('commits');
    expect(s.points[0]!.a.date).toBe('2026-01-29');
    expect(s.points[0]!.b.date).toBe('2026-01-22');
    const csv = buildCsvExport(d, f).trim().split('\n');
    expect(csv.filter((l) => l.startsWith('comparison_series,'))).toHaveLength(2);
    expect(csv.filter((l) => l.startsWith('comparison_point,'))).toHaveLength(
      json.comparisonSeries!.reduce((n, x) => n + x.points.length, 0),
    );
    expect(csv.every((l) => !/privateRepo|token|,events,/i.test(l))).toBe(true);
  });
});

describe('an entirely unavailable metric stays identified and listed, never zero, never dropped', () => {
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

  it('keeps the grouped layout and every series; flags the unavailable one', () => {
    const g = buildSelectionSeries(noReviews, f)!;
    expect(g.mode).toBe('grouped');
    expect(g.unavailable).toEqual(['reviewsSubmitted']);
    expect(g.groups.flatMap((x) => x.items.map((i) => i.id))).toEqual([...four]);
    const reviews = g.groups.flatMap((x) => x.items).find((i) => i.id === 'reviewsSubmitted')!;
    expect(reviews.points.every((p) => p.value === null)).toBe(true);
  });

  it('the mode is honoured even when only one of two metrics has values', () => {
    const only = { ...f, metrics: ['commitsObserved', 'reviewsSubmitted'] as typeof f.metrics };
    expect(buildSelectionSeries(noReviews, only)!.mode).toBe('grouped');
  });

  it('A/B grouped lists the unavailable metric and keeps all series', () => {
    const m = buildMultiComparison(noReviews, { ...f, ...AB, granularity: 'day' }, 'day')!;
    expect(m.unavailable).toEqual(['reviewsSubmitted']);
    expect(m.groups.flatMap((x) => x.items)).toHaveLength(4);
  });
});
