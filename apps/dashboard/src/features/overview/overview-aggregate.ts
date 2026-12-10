import {
  addDays,
  METRICS,
  METRIC_IDS,
  periodInterval,
  type MetricId,
  type MetricValue,
} from '@byetevinn/contracts';
import type { PeriodRow } from '../../shared/data/metrics-helpers.js';

const NON_ADDITIVE = new Set<MetricId>(['currentStreak', 'longestStreak']);
const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;

function isAdditive(id: MetricId): boolean {
  if (NON_ADDITIVE.has(id)) return false;
  const kind = METRICS[id];
  return kind === 'count' || kind === 'signed';
}

function derivedMetric(
  id: MetricId,
  metrics: Record<MetricId, MetricValue>,
  cells: PeriodRow[],
  totalDays: number,
  anyPartial: boolean,
): MetricValue | null {
  const num = (k: MetricId): number | null => {
    const m = metrics[k];
    return m && m.value !== null && m.status !== 'incomplete' ? m.value : null;
  };
  const partialOf = (k: MetricId): boolean => anyPartial || metrics[k]?.status === 'partial';
  const wrap = (val: number | null, partial: boolean): MetricValue =>
    val === null
      ? { value: null, status: 'unavailable' }
      : partial
        ? { value: val, status: 'partial' }
        : val === 0
          ? { value: 0, status: 'zero' }
          : { value: val, status: 'observed' };

  if (id === 'avgContributionsPerDay') {
    const v = num('officialContributions');
    return v !== null && totalDays > 0
      ? wrap(round(v / totalDays, 2), partialOf('officialContributions'))
      : null;
  }
  if (id === 'avgCommitsPerActiveDay') {
    const c = num('commitsObserved');
    const a = num('activeDays');
    return c !== null && a !== null && a > 0
      ? wrap(round(c / a, 2), partialOf('commitsObserved') || partialOf('activeDays'))
      : null;
  }
  if (id === 'avgPrsPerWeek') {
    const p = num('prsCreated');
    return p !== null && totalDays > 0
      ? wrap(round(p / (totalDays / 7), 2), partialOf('prsCreated'))
      : null;
  }
  if (id === 'mergeRate') {
    const p = num('prsCreated');
    if (p === null || p < 5 || cells.some((c) => c.cohortMerged === undefined)) return null;
    const merged = cells.reduce((s, c) => s + (c.cohortMerged ?? 0), 0);
    return merged <= p ? wrap(round((100 * merged) / p, 1), partialOf('prsCreated')) : null;
  }
  return null;
}

function streakValues(
  dailyCells: PeriodRow[],
  start: string,
  end: string,
  ref: string,
): { current: MetricValue; longest: MetricValue } | null {
  const totalDays =
    Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) +
    1;
  if (dailyCells.length !== totalDays) return null;
  const active = new Set<string>();
  let anyPartial = false;
  for (const c of dailyCells) {
    if (c.period.granularity !== 'day') return null;
    const m = c.metrics.activeDays;
    if (
      !m ||
      m.value === null ||
      (m.status !== 'observed' && m.status !== 'zero' && m.status !== 'partial')
    ) {
      return null;
    }
    if (m.status === 'partial' || c.state === 'partial') anyPartial = true;
    if (m.value > 0) active.add(c.period.date);
  }
  let curDay = end > ref ? ref : end;
  if (curDay === ref && !active.has(curDay)) curDay = addDays(curDay, -1);
  let cur = 0;
  while (curDay >= start && active.has(curDay)) {
    cur++;
    curDay = addDays(curDay, -1);
  }
  let longest = 0;
  let run = 0;
  let prev = '';
  for (const d of [...active].sort()) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    if (run > longest) longest = run;
    prev = d;
  }
  const toVal = (v: number): MetricValue =>
    anyPartial
      ? { value: v, status: 'partial' }
      : v === 0
        ? { value: 0, status: 'zero' }
        : { value: v, status: 'observed' };
  return { current: toVal(cur), longest: toVal(longest) };
}

/**
 * Aggregates disjoint published cells over `[start, end]`, computing exact derived averages,
 * cohort `mergeRate` (when `cohortMerged` is present), and streaks when full daily coverage exists.
 * Medians remain `unavailable` for arbitrary custom ranges to avoid inventing values or exposing
 * individual event durations.
 */
export function aggregateCells(
  cells: PeriodRow[],
  start: string,
  end: string,
  dailyCells: PeriodRow[],
  ref: string,
): PeriodRow | undefined {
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
  for (const id of [
    'avgContributionsPerDay',
    'avgCommitsPerActiveDay',
    'avgPrsPerWeek',
    'mergeRate',
  ] as const) {
    const d = derivedMetric(id, metrics, cells, totalDays, anyPartial);
    if (d) metrics[id] = d;
  }
  const streaks = streakValues(dailyCells, start, end, ref);
  if (streaks) {
    metrics.currentStreak = streaks.current;
    metrics.longestStreak = streaks.longest;
  }
  return {
    period: { granularity: 'rolling', days: totalDays, asOf: end },
    state: anyPartial ? 'partial' : 'complete',
    metrics,
  } as PeriodRow;
}
