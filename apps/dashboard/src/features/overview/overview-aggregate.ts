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

function aggregateAdditive(id: MetricId, cells: PeriodRow[], hasCoverageGap: boolean): MetricValue {
  let sum = 0;
  let hasValue = false;
  let anyPartial = false;
  let anyIncomplete = hasCoverageGap;
  let anyUnavailable = false;
  let anySuppressed = false;

  for (const c of cells) {
    const m = c.metrics[id];
    if (!m || m.status === 'unavailable' || m.status === 'future') {
      anyUnavailable = true;
      continue;
    }
    if (m.status === 'suppressed') {
      anySuppressed = true;
      continue;
    }
    if (m.status === 'incomplete') {
      anyIncomplete = true;
      if (m.value !== null) {
        sum += m.value;
        hasValue = true;
      }
      continue;
    }
    if (m.status === 'partial' || c.state === 'partial') anyPartial = true;
    if (m.value !== null) {
      sum += m.value;
      hasValue = true;
    }
  }

  if (!hasValue) {
    if (anySuppressed && !anyUnavailable) return { value: null, status: 'suppressed' };
    if (anyIncomplete && !anyUnavailable) return { value: null, status: 'incomplete' };
    return { value: null, status: 'unavailable' };
  }
  if (anyIncomplete || anyUnavailable || anySuppressed) {
    return { value: sum, status: 'incomplete' };
  }
  if (anyPartial) return { value: sum, status: 'partial' };
  return sum === 0 ? { value: 0, status: 'zero' } : { value: sum, status: 'observed' };
}

function derivedMetric(
  id: MetricId,
  metrics: Record<MetricId, MetricValue>,
  cells: PeriodRow[],
  totalDays: number,
  hasCoverageGap: boolean,
): MetricValue | null {
  const wrap = (val: number | null, partial: boolean): MetricValue =>
    val === null
      ? { value: null, status: 'unavailable' }
      : partial
        ? { value: val, status: 'partial' }
        : val === 0
          ? { value: 0, status: 'zero' }
          : { value: val, status: 'observed' };

  const requireCompleteBase = (keys: readonly MetricId[]): 'ok' | 'incomplete' | 'unavailable' => {
    if (hasCoverageGap) return 'incomplete';
    for (const k of keys) {
      const s = metrics[k]?.status;
      if (!s || s === 'unavailable' || s === 'suppressed' || s === 'future') return 'unavailable';
      if (s === 'incomplete') return 'incomplete';
    }
    return 'ok';
  };

  if (id === 'avgContributionsPerDay') {
    const gate = requireCompleteBase(['officialContributions']);
    if (gate !== 'ok') return { value: null, status: gate };
    const v = metrics.officialContributions.value;
    return v !== null && totalDays > 0
      ? wrap(round(v / totalDays, 2), metrics.officialContributions.status === 'partial')
      : null;
  }
  if (id === 'avgCommitsPerActiveDay') {
    const gate = requireCompleteBase(['commitsObserved', 'activeDays']);
    if (gate !== 'ok') return { value: null, status: gate };
    const c = metrics.commitsObserved.value;
    const a = metrics.activeDays.value;
    return c !== null && a !== null && a > 0
      ? wrap(
          round(c / a, 2),
          metrics.commitsObserved.status === 'partial' || metrics.activeDays.status === 'partial',
        )
      : null;
  }
  if (id === 'avgPrsPerWeek') {
    const gate = requireCompleteBase(['prsCreated']);
    if (gate !== 'ok') return { value: null, status: gate };
    const p = metrics.prsCreated.value;
    return p !== null && totalDays > 0
      ? wrap(round(p / (totalDays / 7), 2), metrics.prsCreated.status === 'partial')
      : null;
  }
  if (id === 'mergeRate') {
    const gate = requireCompleteBase(['prsCreated']);
    if (gate !== 'ok') return { value: null, status: gate };
    const p = metrics.prsCreated.value;
    if (p === null || p < 5 || cells.some((c) => c.cohortMerged === undefined)) return null;
    const merged = cells.reduce((s, c) => s + (c.cohortMerged ?? 0), 0);
    return merged <= p
      ? wrap(round((100 * merged) / p, 1), metrics.prsCreated.status === 'partial')
      : null;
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
  let anyIncomplete = false;
  for (const c of dailyCells) {
    if (c.period.granularity !== 'day') return null;
    const m = c.metrics.activeDays;
    if (!m || m.status === 'unavailable' || m.status === 'suppressed' || m.status === 'future') {
      return null;
    }
    if (m.status === 'incomplete') {
      anyIncomplete = true;
      continue;
    }
    if (m.status === 'partial' || c.state === 'partial') anyPartial = true;
    if ((m.value ?? 0) > 0) active.add(c.period.date);
  }
  if (anyIncomplete) {
    return {
      current: { value: null, status: 'incomplete' },
      longest: { value: null, status: 'incomplete' },
    };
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
 * Aggregates disjoint published cells over `[start, end]` with semantics matching `cells.ts`:
 * preserves `incomplete` lower bounds, never turns missing/incomplete subsets into `observed`/`zero`
 * or exact ratios, and computes exact streaks when full daily coverage exists. Medians remain
 * `unavailable` for arbitrary custom ranges without a precomputed period row.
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
  const anyPartial = cells.some((c) => c.state !== 'complete');
  for (const c of cells) {
    const iv = periodInterval(c.period);
    const effEnd = iv.end > end ? end : iv.end;
    const effStart = iv.start < start ? start : iv.start;
    if (effStart <= effEnd) {
      coveredDays +=
        Math.round(
          (Date.parse(`${effEnd}T00:00:00Z`) - Date.parse(`${effStart}T00:00:00Z`)) / 86_400_000,
        ) + 1;
    }
  }
  const hasCoverageGap = coveredDays < totalDays;

  const metrics = {} as Record<MetricId, MetricValue>;
  for (const id of METRIC_IDS) {
    metrics[id] = isAdditive(id)
      ? aggregateAdditive(id, cells, hasCoverageGap)
      : { value: null, status: 'unavailable' };
  }
  for (const id of [
    'avgContributionsPerDay',
    'avgCommitsPerActiveDay',
    'avgPrsPerWeek',
    'mergeRate',
  ] as const) {
    const d = derivedMetric(id, metrics, cells, totalDays, hasCoverageGap);
    if (d) metrics[id] = d;
  }
  const streaks = streakValues(dailyCells, start, end, ref);
  if (streaks) {
    metrics.currentStreak = streaks.current;
    metrics.longestStreak = streaks.longest;
  }
  const rowState = anyPartial || hasCoverageGap ? 'partial' : 'complete';
  if (rowState === 'partial') {
    for (const id of METRIC_IDS) {
      const m = metrics[id];
      if (m && (m.status === 'observed' || m.status === 'zero')) {
        metrics[id] = { value: m.value, status: 'partial' };
      }
    }
  }
  return {
    period: { granularity: 'custom', from: start, to: end },
    state: rowState,
    metrics,
  };
}
