import { addDays, METRICS, type MetricId, type PublicDataset } from '@byetevinn/contracts';
import type { SeriesPoint } from './metrics-helpers.js';
import {
  dayCount,
  selectSeries,
  type Interval,
  type SelectionCoverage,
} from './range-selection.js';

/** `week` is built only from published daily cells; there is no intraday or invented data. */
export type PeriodGranularity = 'day' | 'week' | 'month' | 'year';

export interface PeriodSeries {
  granularity: PeriodGranularity;
  points: SeriesPoint[];
  /** Civil interval the period asked for (already clamped to the reference date). */
  requested: Interval | null;
  /** Union of what the points really cover (whole days/weeks clipped to the period, whole months/years). */
  represented: Interval | null;
  coverage: SelectionCoverage;
  /** The ideal granularity was not available (no daily cells), so a coarser published one was used. */
  fallback: boolean;
}

/** Granularity chosen from the period alone: the same rule feeds every chart of an area. */
export function idealGranularity(ovp: string, interval: Interval): PeriodGranularity {
  if (ovp === '7d' || ovp === '30d' || ovp === 'this-month' || ovp.startsWith('month:'))
    return 'day';
  if (ovp === '90d') return 'week';
  if (ovp === '365d' || ovp === 'this-year' || ovp === 'prev-year' || ovp.startsWith('year:'))
    return 'month';
  const days = dayCount(interval);
  if (ovp === 'history') return days <= 1100 ? 'month' : 'year';
  // custom (or anything else): adaptive
  if (days <= 45) return 'day';
  if (days <= 180) return 'week';
  return days <= 1100 ? 'month' : 'year';
}

/** Monday of the ISO week containing `date`. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}

function isAdditive(metric: MetricId): boolean {
  const kind = METRICS[metric];
  return kind === 'count' || kind === 'signed';
}

/**
 * Weekly buckets from published daily points. A bucket only holds days inside the period (never a day
 * from outside), so edge weeks are shorter; a week with a missing or incomplete day is `partial`, one
 * with no numeric day keeps its non-numeric status (never a zero).
 */
export function weeklyFromDaily(days: readonly SeriesPoint[], period: Interval): SeriesPoint[] {
  const byWeek = new Map<string, SeriesPoint[]>();
  for (const d of days) {
    const w = weekStart(d.label);
    byWeek.set(w, [...(byWeek.get(w) ?? []), d]);
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([w, cells]) => {
      const first = w < period.start ? period.start : w;
      const last = addDays(w, 6) > period.end ? period.end : addDays(w, 6);
      const numeric = cells.filter((c) => c.value !== null);
      const sum = numeric.reduce((acc, c) => acc + (c.value ?? 0), 0);
      const complete =
        cells.length === dayCount({ start: first, end: last }) &&
        cells.every(
          (c) => c.value !== null && c.state === 'complete' && c.metricStatus !== 'partial',
        );
      const suppressed = cells.some((c) => c.metricStatus === 'suppressed');
      const status: SeriesPoint['metricStatus'] =
        numeric.length === 0
          ? suppressed
            ? 'suppressed'
            : 'unavailable'
          : !complete
            ? 'partial'
            : sum === 0
              ? 'zero'
              : 'observed';
      return {
        key: `week:${first}`,
        label: first,
        value: numeric.length === 0 ? null : sum,
        state: complete ? 'complete' : 'partial',
        metricStatus: status,
      } satisfies SeriesPoint;
    });
}

/**
 * One metric over the period of the local filter, at the granularity the period calls for. Reuses the
 * explorer selection (whole published cells inside the interval; boundary months/years excluded, never
 * pro-rated), so charts, KPIs and tables of an area describe the same civil interval.
 */
export function periodSeries(
  dataset: PublicDataset,
  metric: MetricId,
  interval: Interval | null,
  ovp: string,
): PeriodSeries {
  const empty = (g: PeriodGranularity): PeriodSeries => ({
    granularity: g,
    points: [],
    requested: null,
    represented: null,
    coverage: 'none',
    fallback: false,
  });
  if (!interval) return empty('month');
  const ideal = idealGranularity(ovp, interval);
  const dailyOk = dataset.granularity.day === 'available';
  const needsDaily = ideal === 'day' || ideal === 'week';
  const weekOk = ideal !== 'week' || isAdditive(metric);
  const granularity: PeriodGranularity = needsDaily && (!dailyOk || !weekOk) ? 'month' : ideal;
  const base = granularity === 'week' ? 'day' : granularity;
  const sel = selectSeries(dataset, {
    metric,
    granularity: base,
    range: 'custom',
    year: '',
    month: '',
    from: interval.start,
    to: interval.end,
  });
  const requested = sel.requested ?? interval;
  const points = granularity === 'week' ? weeklyFromDaily(sel.points, requested) : sel.points;
  return {
    granularity,
    points,
    requested: sel.requested,
    represented: sel.represented,
    coverage: sel.coverage,
    fallback: granularity !== ideal,
  };
}
