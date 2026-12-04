import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import type { CompareOutcome, CompareSide } from '../../shared/data/compare-selection.js';
import {
  buildComparisonModel,
  summarize,
  type AlignedRow,
  type ComparisonModel,
} from '../../shared/data/comparison-engine.js';
import type { SeriesPoint } from '../../shared/data/metrics-helpers.js';
import {
  groupEligibility,
  unitOf,
  type GroupBlock,
  type GroupMode,
  type MetricUnit,
} from '../../shared/data/metric-groups.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';
import { selectionFor } from './selection.js';
import { pickComparison } from './pick-comparison.js';

export type SeriesUnit = MetricUnit | 'events';

export interface SeriesModel {
  /** Metric id, or `events` for the grouped "selected events" series. */
  id: MetricId | 'events';
  metrics: MetricId[];
  unit: SeriesUnit;
  model: ComparisonModel;
}

export interface MultiModel {
  /** Effective mode: grouped only when the selection is eligible. */
  mode: GroupMode;
  /** Why grouped is unavailable for a multi-selection (null when eligible or single). */
  blocked: GroupBlock | null;
  /** Eligible components with no published value at all: left out of the sum and said so. */
  unavailable: MetricId[];
  /** One entry per unit: series with different units never share an axis. */
  groups: { unit: SeriesUnit; series: SeriesModel[] }[];
}

/** True when at least one side/position of the series has a published numeric value. */
const hasValue = (rows: readonly AlignedRow[]): boolean =>
  rows.some((r) => r.a?.value != null || r.b?.value != null);

const sumOrNull = (xs: readonly (number | null)[]): number | null =>
  xs.some((x) => x === null) ? null : xs.reduce<number>((s, x) => s + (x as number), 0);

function mergeSide(sides: readonly CompareSide[]): CompareSide {
  const first = sides[0]!;
  const order = ['none', 'partial', 'exact'] as const;
  const worst = sides.reduce(
    (w, s) => (order.indexOf(s.coverage) < order.indexOf(w) ? s.coverage : w),
    first.coverage,
  );
  return {
    label: first.label,
    interval: first.interval,
    total: sumOrNull(sides.map((s) => s.total)),
    counted: Math.min(...sides.map((s) => s.counted)),
    coverage: worst,
  };
}

/** A grouped point exists only when EVERY component is known: never a silent partial sum. */
function mergePoint(index: number, pts: readonly (SeriesPoint | null)[]): SeriesPoint | null {
  const real = pts.filter((p): p is SeriesPoint => p !== null);
  const first = real[0];
  if (!first) return null;
  const complete = real.length === pts.length && real.every((p) => p.value !== null);
  const partial = real.some((p) => p.state === 'partial' || p.metricStatus === 'partial');
  const value = complete ? sumOrNull(real.map((p) => p.value)) : null;
  return {
    key: `events:${index}`,
    label: first.label,
    value,
    state: partial ? 'partial' : first.state,
    metricStatus:
      value === null ? 'unavailable' : partial ? 'partial' : value === 0 ? 'zero' : 'observed',
  };
}

export function mergeModels(models: readonly ComparisonModel[]): ComparisonModel {
  const outcomes = models.map((m) => m.outcome);
  const a = mergeSide(outcomes.map((o) => o.a));
  const b = mergeSide(outcomes.map((o) => o.b));
  const bad = outcomes.find((o) => !o.result.comparable);
  const delta = a.total !== null && b.total !== null ? a.total - b.total : null;
  const outcome: CompareOutcome = {
    granularity: outcomes[0]!.granularity,
    a,
    b,
    result: bad
      ? {
          comparable: false,
          delta: null,
          ratioPercent: null,
          ...(bad.result.reason ? { reason: bad.result.reason } : {}),
        }
      : {
          comparable: delta !== null,
          delta,
          ratioPercent: delta !== null && b.total! > 0 ? (delta / b.total!) * 100 : null,
        },
  };
  const max = Math.max(...models.map((m) => m.rows.length));
  const rows: AlignedRow[] = [];
  for (let i = 0; i < max; i++) {
    const at = (side: 'a' | 'b') => models.map((m) => m.rows[i]?.[side] ?? null);
    rows.push({ index: i, a: mergePoint(i, at('a')), b: mergePoint(i, at('b')) });
  }
  return { outcome, rows, summary: summarize('commitsObserved', outcome, rows) };
}

/** Every selected metric through the one comparison engine; grouped mode only merges eligible events. */
export function buildMultiComparison(
  dataset: PublicDataset,
  f: UrlFilterState,
  granularity: SeriesGranularity,
): MultiModel | null {
  const ids = f.metrics.length >= 2 ? f.metrics : [f.metric];
  const per: SeriesModel[] = [];
  for (const id of ids) {
    const outcome = pickComparison(dataset, { ...f, metric: id }, granularity);
    if (!outcome) return null;
    per.push({
      id,
      metrics: [id],
      unit: unitOf(id),
      model: buildComparisonModel(dataset, id, outcome),
    });
  }
  const eligibility = groupEligibility(ids);
  const usable = per.filter((s) => hasValue(s.model.rows));
  const unavailable = per.filter((s) => !usable.includes(s)).map((s) => s.id as MetricId);
  const canGroup = eligibility.ok && usable.length >= 2;
  const blocked =
    ids.length < 2 ? null : !eligibility.ok ? eligibility.reason : canGroup ? null : 'unavailable';
  if (canGroup && f.cmode === 'grouped') {
    const merged: SeriesModel = {
      id: 'events',
      metrics: usable.map((s) => s.id as MetricId),
      unit: 'events',
      model: mergeModels(usable.map((s) => s.model)),
    };
    return {
      mode: 'grouped',
      blocked,
      unavailable,
      groups: [{ unit: 'events', series: [merged] }],
    };
  }
  const groups: MultiModel['groups'] = [];
  for (const s of per) {
    const g = groups.find((x) => x.unit === s.unit);
    if (g) g.series.push(s);
    else groups.push({ unit: s.unit, series: [s] });
  }
  return { mode: 'separate', blocked, unavailable, groups };
}

export interface SelectionSeries {
  id: MetricId | 'events';
  metrics: MetricId[];
  points: SeriesPoint[];
}

/**
 * Multi-selection WITHOUT A/B: one series per metric over the same selected range, or one grouped
 * "selected events" series (a point exists only when every component is known).
 */
export function buildSelectionSeries(
  dataset: PublicDataset,
  f: UrlFilterState,
): {
  mode: GroupMode;
  blocked: GroupBlock | null;
  unavailable: MetricId[];
  series: SelectionSeries[];
} | null {
  if (f.metrics.length < 2) return null;
  const per = f.metrics.map((id) => ({
    id,
    points: selectionFor(dataset, { ...f, metric: id }).points,
  }));
  const eligibility = groupEligibility(f.metrics);
  const usable = per.filter((s) => s.points.some((p) => p.value !== null));
  const unavailable = per.filter((s) => !usable.includes(s)).map((s) => s.id);
  const canGroup = eligibility.ok && usable.length >= 2;
  const blocked = eligibility.ok ? (canGroup ? null : 'unavailable') : eligibility.reason;
  if (!canGroup || f.cmode !== 'grouped')
    return {
      mode: 'separate',
      blocked,
      unavailable,
      series: per.map((s) => ({ id: s.id, metrics: [s.id], points: s.points })),
    };
  const length = Math.max(...usable.map((s) => s.points.length));
  const points: SeriesPoint[] = [];
  for (let i = 0; i < length; i++) {
    const merged = mergePoint(
      i,
      usable.map((s) => s.points[i] ?? null),
    );
    if (merged) points.push({ ...merged, key: usable[0]!.points[i]?.key ?? merged.key });
  }
  return {
    mode: 'grouped',
    blocked,
    unavailable,
    series: [{ id: 'events', metrics: usable.map((s) => s.id), points }],
  };
}
