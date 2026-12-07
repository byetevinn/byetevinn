import {
  addDays,
  localDate,
  METRICS,
  METRIC_IDS,
  periodInterval,
  type MetricId,
  type MetricValue,
  type PublicDataset,
} from '@byetevinn/contracts';
import { comparePeriodsSafe, type PeriodRow } from '../../shared/data/metrics-helpers.js';
import { isRealDate } from '../../shared/data/range-selection.js';

export const DEFAULT_OVERVIEW_PERIOD = '30d';

export interface OverviewPeriod {
  key: string;
  row: PeriodRow | undefined;
  interval: { start: string; end: string } | null;
  /** Published predecessor key for a comparison (calendar year/month only; rolling/custom windows have none). */
  previousKey: string | null;
}

const NON_ADDITIVE = new Set<MetricId>(['currentStreak', 'longestStreak']);

function isAdditive(id: MetricId): boolean {
  if (NON_ADDITIVE.has(id)) return false;
  const kind = METRICS[id];
  return kind === 'count' || kind === 'signed';
}

function aggregateCells(cells: PeriodRow[], start: string, end: string): PeriodRow | undefined {
  if (cells.length === 0) return undefined;
  const totalDays =
    Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) +
    1;
  let coveredDays = 0;
  let anyPartial = cells.some((c) => c.state !== 'complete');
  for (const c of cells) {
    const iv = periodInterval(c.period);
    coveredDays +=
      Math.round(
        (Date.parse(`${iv.end}T00:00:00Z`) - Date.parse(`${iv.start}T00:00:00Z`)) / 86_400_000,
      ) + 1;
  }
  if (coveredDays < totalDays) anyPartial = true;

  const metrics = {} as Record<MetricId, MetricValue>;
  for (const id of METRIC_IDS) {
    if (!isAdditive(id)) {
      metrics[id] = { value: null, status: 'unavailable' };
      continue;
    }
    let sum = 0;
    let hasValue = false;
    let suppressed = false;
    let partial = anyPartial;
    for (const c of cells) {
      const m = c.metrics[id];
      if (!m) continue;
      if (m.status === 'suppressed') suppressed = true;
      if (m.status === 'partial' || m.status === 'incomplete') partial = true;
      if (
        m.value !== null &&
        (m.status === 'observed' || m.status === 'zero' || m.status === 'partial')
      ) {
        sum += m.value;
        hasValue = true;
      }
    }
    if (suppressed && !hasValue) {
      metrics[id] = { value: null, status: 'suppressed' };
    } else if (!hasValue) {
      metrics[id] = { value: null, status: 'unavailable' };
    } else if (partial) {
      metrics[id] = { value: sum, status: 'partial' };
    } else if (sum === 0) {
      metrics[id] = { value: 0, status: 'zero' };
    } else {
      metrics[id] = { value: sum, status: 'observed' };
    }
  }
  return {
    period: { granularity: 'rolling', days: totalDays, asOf: end },
    state: anyPartial ? 'partial' : 'complete',
    metrics,
  } as PeriodRow;
}

function resolveIntervalRow(
  dataset: PublicDataset,
  start: string,
  end: string,
): PeriodRow | undefined {
  const exact = dataset.periods.find((r) => {
    if (r.state === 'future') return false;
    const iv = periodInterval(r.period);
    return iv.start === start && iv.end === end;
  });
  if (exact) return exact;

  const selected: PeriodRow[] = [];
  const covered: Array<{ start: string; end: string }> = [];
  const isCovered = (s: string, e: string) => covered.some((c) => s >= c.start && e <= c.end);

  const pickGranularity = (g: 'year' | 'month' | 'day') => {
    for (const r of dataset.periods) {
      if (r.period.granularity !== g || r.state === 'future') continue;
      const iv = periodInterval(r.period);
      if (iv.start >= start && iv.end <= end && !isCovered(iv.start, iv.end)) {
        selected.push(r);
        covered.push(iv);
      }
    }
  };

  pickGranularity('year');
  pickGranularity('month');
  if (dataset.granularity.day === 'available') pickGranularity('day');
  return aggregateCells(selected, start, end);
}

/** Published periods a user may choose, newest first (only what the snapshot really contains). */
export function overviewChoices(dataset: PublicDataset): { years: string[]; months: string[] } {
  const pick = (g: 'year' | 'month'): string[] =>
    dataset.periods
      .flatMap((p) =>
        p.period.granularity === 'year' && g === 'year'
          ? [String(p.period.year)]
          : p.period.granularity === 'month' && g === 'month'
            ? [p.period.month]
            : [],
      )
      .sort((a, b) => b.localeCompare(a));
  return { years: pick('year'), months: pick('month') };
}

const prevMonth = (m: string): string => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

/**
 * Resolves the Overview period against PUBLISHED records only: a month is never split into days and
 * a missing record is reported as absent, never estimated. Default: the rolling 30 days.
 */
export function resolveOverviewPeriod(dataset: PublicDataset, ovp: string): OverviewPeriod {
  const [kind, value = ''] = ovp.split(':');
  const find = (pred: (p: PeriodRow['period']) => boolean): PeriodRow | undefined =>
    dataset.periods.find((r) => pred(r.period));
  const ref = localDate(dataset.generatedAt);
  let row: PeriodRow | undefined;
  let previousKey: string | null = null;
  let interval: { start: string; end: string } | null = null;

  if (kind === 'year' || ovp === 'this-year' || ovp === 'prev-year') {
    const y =
      ovp === 'this-year'
        ? ref.slice(0, 4)
        : ovp === 'prev-year'
          ? String(Number(ref.slice(0, 4)) - 1)
          : value;
    row = find((p) => p.granularity === 'year' && String(p.year) === y);
    previousKey = `year:${Number(y) - 1}`;
  } else if (kind === 'month' || ovp === 'this-month') {
    const m = ovp === 'this-month' ? ref.slice(0, 7) : value;
    row = find((p) => p.granularity === 'month' && p.month === m);
    previousKey = `month:${prevMonth(m)}`;
  } else if (ovp === 'history') {
    row = find((p) => p.granularity === 'history');
    if (!row) {
      const starts = dataset.periods
        .filter((p) => p.state !== 'future')
        .map((p) => periodInterval(p.period).start)
        .sort();
      const firstStart = starts[0];
      if (firstStart && firstStart <= ref) {
        interval = { start: firstStart, end: ref };
        row = resolveIntervalRow(dataset, firstStart, ref);
      }
    }
  } else if (ovp === '7d' || ovp === '90d') {
    const days = ovp === '7d' ? 7 : 90;
    const published = find((p) => p.granularity === 'rolling' && p.days === days);
    if (published) {
      row = published;
    } else {
      const start = addDays(ref, ovp === '7d' ? -6 : -89);
      interval = { start, end: ref };
      row = resolveIntervalRow(dataset, start, ref);
    }
  } else if (kind === 'custom') {
    const [from = '', to = ''] = value.split('..');
    if (isRealDate(from) && isRealDate(to) && from <= to && from <= ref) {
      const clampedEnd = to > ref ? ref : to;
      interval = { start: from, end: clampedEnd };
      row = resolveIntervalRow(dataset, from, clampedEnd);
    }
  } else {
    const days = ovp === '365d' ? 365 : 30;
    row = find((p) => p.granularity === 'rolling' && p.days === days);
  }

  return {
    key: ovp,
    row,
    interval: interval ?? (row ? periodInterval(row.period) : null),
    previousKey,
  };
}

/** KPI comparison with the previous calendar period, or null when the period type has none. */
export function kpiComparison(dataset: PublicDataset, metric: MetricId, period: OverviewPeriod) {
  return period.previousKey && period.key !== DEFAULT_OVERVIEW_PERIOD
    ? comparePeriodsSafe(dataset, metric, period.key, period.previousKey)
    : null;
}

export interface PeriodAxes {
  /** The civil period is still open (its end reaches the snapshot reference date). */
  open: boolean;
  /** The period is closed but the published data does not cover all of it: a coverage matter. */
  gap: boolean;
}

/** Separates "period in progress" (calendar axis) from "published data missing" (coverage axis). */
export function periodAxes(dataset: PublicDataset, period: OverviewPeriod): PeriodAxes {
  const partial = period.row?.state === 'partial';
  const reachesRef = !!period.interval && period.interval.end >= localDate(dataset.generatedAt);
  return { open: partial && reachesRef, gap: partial && !reachesRef };
}
