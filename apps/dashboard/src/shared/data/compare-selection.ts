import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { addDays } from '@byetevinn/contracts';
import { comparePeriodsSafe, type SafeComparison } from './metrics-helpers.js';
import {
  isRealDate,
  selectSeries,
  type Interval,
  type SeriesGranularity,
} from './range-selection.js';
import { seriesStats } from './series-stats.js';

export type CompareMode = 'none' | 'prev-month' | 'prev-year' | 'years' | 'periods';

/** User-chosen comparison (URL state): two explicit years, or two explicit date intervals. */
export interface CompareRequest {
  mode: CompareMode;
  /** `years`: A and B. */
  yearA: string;
  yearB: string;
  /** `periods`: A = [fromA, toA], B = [fromB, toB]. */
  fromA: string;
  toA: string;
  fromB: string;
  toB: string;
}

export type CompareIssue =
  | 'missing'
  | 'invalid_dates'
  | 'incomplete'
  | 'unavailable'
  | 'coverage'
  | 'not_additive'
  | 'duration'
  | 'history';

export interface CompareSide {
  label: string;
  interval: Interval | null;
  total: number | null;
  /** Complete periods that make up the total (never partial, unavailable or suppressed ones). */
  counted: number;
  coverage: 'exact' | 'partial' | 'none';
}

export interface CompareOutcome {
  /** Effective granularity of the comparison itself (independent of the chart filter). */
  granularity: SeriesGranularity;
  /** `a` is the subject, `b` the reference: delta = a − b. */
  a: CompareSide;
  b: CompareSide;
  result: SafeComparison;
}

const dayCount = (i: Interval): number =>
  (Date.parse(`${i.end}T00:00:00Z`) - Date.parse(`${i.start}T00:00:00Z`)) / 86_400_000 + 1;

function side(
  dataset: PublicDataset,
  metric: MetricId,
  granularity: SeriesGranularity,
  from: string,
  to: string,
): CompareSide {
  const label = isRealDate(from) && isRealDate(to) ? `${from} → ${to}` : '';
  if (!isRealDate(from) || !isRealDate(to) || from > to)
    return { label, interval: null, total: null, counted: 0, coverage: 'none' };
  const sel = selectSeries(dataset, {
    metric,
    granularity,
    range: 'custom',
    year: '',
    month: '',
    from,
    to,
  });
  const stats = seriesStats(metric, sel.points);
  const fullCover =
    sel.coverage === 'exact' &&
    sel.represented !== null &&
    sel.represented.start === from &&
    sel.represented.end === to;
  const coverage: CompareSide['coverage'] = fullCover
    ? 'exact'
    : sel.points.length > 0
      ? 'partial'
      : 'none';
  return {
    label,
    interval:
      sel.represented ??
      (from <= sel.referenceDate
        ? { start: from, end: to > sel.referenceDate ? sel.referenceDate : to }
        : null),
    // A total only exists when the ENTIRE requested [from, to] interval is covered by complete, observed periods.
    total: fullCover && stats.excluded === 0 ? stats.total : null,
    counted: stats.counted,
    coverage,
  };
}

const no = (reason: CompareIssue): SafeComparison => ({
  comparable: false,
  delta: null,
  ratioPercent: null,
  reason,
});

/**
 * Compares two arbitrary intervals using ONLY published periods of the chosen granularity (a month
 * is never split into days). Comparable only when both sides are exactly covered by complete
 * observed periods, the metric is additive and both intervals last the same number of days.
 */
export function compareIntervals(
  dataset: PublicDataset,
  metric: MetricId,
  granularity: SeriesGranularity,
  a: Interval,
  b: Interval,
): CompareOutcome {
  const sa = side(dataset, metric, granularity, a.start, a.end);
  const sb = side(dataset, metric, granularity, b.start, b.end);
  const outcome = (result: SafeComparison): CompareOutcome => ({
    granularity,
    a: sa,
    b: sb,
    result,
  });
  if (
    !isRealDate(a.start) ||
    !isRealDate(a.end) ||
    a.start > a.end ||
    !isRealDate(b.start) ||
    !isRealDate(b.end) ||
    b.start > b.end
  )
    return outcome(no('invalid_dates'));
  if (!seriesStats(metric, []).additive) return outcome(no('not_additive'));
  if (sa.coverage !== 'exact' || sb.coverage !== 'exact' || !sa.interval || !sb.interval)
    return outcome(no('coverage'));
  if (sa.total === null || sb.total === null) return outcome(no('unavailable'));
  if (dayCount(sa.interval) !== dayCount(sb.interval)) return outcome(no('duration'));
  const delta = sa.total - sb.total;
  return outcome({
    comparable: true,
    delta,
    ratioPercent: sb.total > 0 ? (delta / sb.total) * 100 : null,
  });
}

/** Two explicit years, through the published yearly aggregates (same rules as the preset comparisons). */
export function compareYears(
  dataset: PublicDataset,
  metric: MetricId,
  yearA: string,
  yearB: string,
): CompareOutcome {
  const side = (y: string): CompareSide => {
    const validYear = /^\d{4}$/.test(y);
    const rec = validYear
      ? dataset.periods.find((p) => p.period.granularity === 'year' && String(p.period.year) === y)
      : undefined;
    const m = rec?.metrics[metric];
    const usable =
      rec?.state === 'complete' && m && (m.status === 'observed' || m.status === 'zero');
    return {
      label: validYear ? y : '',
      interval: validYear ? { start: `${y}-01-01`, end: `${y}-12-31` } : null,
      total: usable ? m.value : null,
      counted: usable ? 1 : 0,
      coverage: usable ? 'exact' : 'none',
    };
  };
  const [a, b] = [side(yearA), side(yearB)];
  if (!a.interval || !b.interval) return { granularity: 'year', a, b, result: no('missing') };
  return {
    granularity: 'year',
    a,
    b,
    result: comparePeriodsSafe(dataset, metric, `year:${yearA}`, `year:${yearB}`),
  };
}

/** Shifts an interval back by whole days (helper for presets expressed as intervals). */
export const shiftInterval = (i: Interval, days: number): Interval => ({
  start: addDays(i.start, -days),
  end: addDays(i.end, -days),
});
