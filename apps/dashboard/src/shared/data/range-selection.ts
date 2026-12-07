import {
  addDays,
  localDate,
  periodInterval,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import { buildSeries, type SeriesPoint } from './metrics-helpers.js';

export type RangeKind = '30d' | '365d' | 'history' | 'year' | 'month' | 'custom';
export type SeriesGranularity = 'day' | 'month' | 'year';

export interface RangeRequest {
  metric: MetricId;
  granularity: SeriesGranularity;
  range: RangeKind;
  year: string;
  month: string;
  from: string;
  to: string;
}

export type SelectionIssue =
  | 'invalid_date'
  | 'inverted_range'
  | 'future_date'
  | 'missing_year'
  | 'missing_month'
  | 'granularity_unavailable'
  | 'boundary_periods_excluded'
  | 'no_covered_period';

export type SelectionCoverage = 'exact' | 'partial' | 'none';

export interface Interval {
  start: string;
  end: string;
}

export interface RangeSelection {
  /** Inclusive interval the user asked for, already clamped to the snapshot reference date. */
  requested: Interval | null;
  /** Union of the intervals of the periods actually shown; null when nothing could be shown. */
  represented: Interval | null;
  coverage: SelectionCoverage;
  granularity: SeriesGranularity;
  points: SeriesPoint[];
  /** Periods that only partially overlap the request: excluded, never pro-rated or estimated. */
  boundaryPeriods: string[];
  issues: SelectionIssue[];
  referenceDate: string;
}

/** Inclusive number of calendar days of an interval. */
export const dayCount = (i: Interval): number =>
  (Date.parse(`${i.end}T00:00:00Z`) - Date.parse(`${i.start}T00:00:00Z`)) / 86_400_000 + 1;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Calendar-valid `YYYY-MM-DD` (never throws: `2026-99-99` and `2026-02-30` are simply not real dates). */
export function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s;
}

/** Reference "today" of the snapshot, in America/Sao_Paulo (never the viewer's clock). */
export const referenceDate = (d: PublicDataset): string => localDate(d.generatedAt);

function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function resolveRequestedInterval(
  req: RangeRequest,
  ref: string,
  firstDate: string,
): { interval: Interval | null; issues: SelectionIssue[] } {
  const bad = (i: SelectionIssue) => ({ interval: null, issues: [i] });
  switch (req.range) {
    case '30d':
      return { interval: { start: addDays(ref, -29), end: ref }, issues: [] };
    case '365d':
      return { interval: { start: addDays(ref, -364), end: ref }, issues: [] };
    case 'history':
      return { interval: { start: firstDate, end: ref }, issues: [] };
    case 'year': {
      if (!/^\d{4}$/.test(req.year)) return bad('missing_year');
      const start = `${req.year}-01-01`;
      if (start > ref) return bad('future_date');
      const end = `${req.year}-12-31`;
      return { interval: { start, end: end > ref ? ref : end }, issues: [] };
    }
    case 'month': {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(req.month)) return bad('missing_month');
      const start = `${req.month}-01`;
      if (start > ref) return bad('future_date');
      const end = lastDayOfMonth(req.month);
      return { interval: { start, end: end > ref ? ref : end }, issues: [] };
    }
    case 'custom': {
      if (!isRealDate(req.from) || !isRealDate(req.to)) return bad('invalid_date');
      if (req.from > req.to) return bad('inverted_range');
      if (req.from > ref) return bad('future_date');
      return { interval: { start: req.from, end: req.to > ref ? ref : req.to }, issues: [] };
    }
  }
}

const clamp = (i: Interval, ref: string): Interval => ({
  start: i.start,
  end: i.end > ref ? ref : i.end,
});

/**
 * Single source of truth for chart, table, CSV and JSON: selects published periods of the chosen
 * granularity that lie entirely inside the requested interval. Periods that cross a boundary are
 * excluded (a whole month is never attributed to a fraction of the range, nor pro-rated), and the
 * result states what was requested, what is represented and how well it is covered.
 */
export function selectSeries(dataset: PublicDataset, req: RangeRequest): RangeSelection {
  const ref = referenceDate(dataset);
  const issues: SelectionIssue[] = [];
  const dailyOk = dataset.granularity.day === 'available';
  const granularity: SeriesGranularity =
    req.granularity === 'day' && !dailyOk ? 'month' : req.granularity;
  if (granularity !== req.granularity) issues.push('granularity_unavailable');

  const all = buildSeries(dataset, req.metric, granularity);
  const firstDate = all.length > 0 ? intervalOfKey(all[0]!.key).start : ref;
  const { interval, issues: reqIssues } = resolveRequestedInterval(req, ref, firstDate);
  issues.push(...reqIssues);
  const base = { granularity, issues, referenceDate: ref, boundaryPeriods: [] as string[] };
  if (!interval) {
    return { ...base, requested: null, represented: null, coverage: 'none', points: [] };
  }

  const points: SeriesPoint[] = [];
  const boundary: string[] = [];
  for (const p of all) {
    if (p.state === 'future') continue;
    const iv = clamp(intervalOfKey(p.key), ref);
    if (iv.end < interval.start || iv.start > interval.end) continue;
    if (iv.start >= interval.start && iv.end <= interval.end) points.push(p);
    else boundary.push(p.key);
  }
  if (boundary.length > 0) issues.push('boundary_periods_excluded');
  if (points.length === 0) {
    issues.push('no_covered_period');
    return {
      ...base,
      boundaryPeriods: boundary,
      requested: interval,
      represented: null,
      coverage: 'none',
      points,
    };
  }
  const represented: Interval = {
    start: intervalOfKey(points[0]!.key).start,
    end: clamp(intervalOfKey(points[points.length - 1]!.key), ref).end,
  };
  const exact =
    represented.start === interval.start &&
    represented.end === interval.end &&
    boundary.length === 0 &&
    contiguous(points, ref);
  return {
    ...base,
    boundaryPeriods: boundary,
    requested: interval,
    represented,
    coverage: exact ? 'exact' : 'partial',
    points,
  };
}

function contiguous(points: readonly SeriesPoint[], ref: string): boolean {
  for (let i = 1; i < points.length; i++) {
    const prev = clamp(intervalOfKey(points[i - 1]!.key), ref);
    if (addDays(prev.end, 1) !== intervalOfKey(points[i]!.key).start) return false;
  }
  return true;
}

/** Interval of a `day:`/`month:`/`year:` period key. */
export function intervalOfKey(key: string): Interval {
  const [kind, value = ''] = key.split(':');
  if (kind === 'day') return periodInterval({ granularity: 'day', date: value });
  if (kind === 'month') return periodInterval({ granularity: 'month', month: value });
  return periodInterval({ granularity: 'year', year: Number(value) });
}

/** Published rolling aggregate (7/30/90/365) whose window ends at the snapshot reference date, if any. */
export function rollingTotal(
  dataset: PublicDataset,
  metric: MetricId,
  days: 7 | 30 | 90 | 365,
): { value: number; status: string } | null {
  const ref = referenceDate(dataset);
  const rec = dataset.periods.find(
    (p) => p.period.granularity === 'rolling' && p.period.days === days && p.period.asOf === ref,
  );
  const m = rec?.metrics[metric];
  return m && m.value !== null ? { value: m.value, status: m.status } : null;
}
