import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  buildComparisonModel,
  type AlignedRow,
  type ComparisonModel,
} from '../../shared/data/comparison-engine.js';
import type { SeriesPoint } from '../../shared/data/metrics-helpers.js';
import {
  layoutGroups,
  unitOf,
  type GroupMode,
  type LayoutGroup,
  type MetricUnit,
} from '../../shared/data/metric-groups.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';
import { selectionFor } from './selection.js';
import { pickComparison } from './pick-comparison.js';

export interface SeriesModel {
  id: MetricId;
  /** Kept as a one-element list for export readers of the 2.4 shape. */
  metrics: MetricId[];
  unit: MetricUnit;
  model: ComparisonModel;
}

export interface MultiModel {
  mode: GroupMode;
  /** Metrics with no published value in the selected periods: still drawn/listed, never dropped. */
  unavailable: MetricId[];
  /** Chart layout: one group per metric (separate) or per scale family (grouped). No sums. */
  groups: LayoutGroup<SeriesModel>[];
}

/** True when at least one side/position of the series has a published numeric value. */
const hasValue = (rows: readonly AlignedRow[]): boolean =>
  rows.some((r) => r.a?.value != null || r.b?.value != null);

/** Every selected metric through the one comparison engine, laid out for visual grouping only. */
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
  return {
    mode: f.cmode,
    unavailable: per.filter((s) => !hasValue(s.model.rows)).map((s) => s.id),
    groups: layoutGroups(per, f.cmode),
  };
}

export interface SelectionSeries {
  id: MetricId;
  points: SeriesPoint[];
}

/** Multi-selection WITHOUT A/B: one series per metric over the same selected range, laid out visually. */
export function buildSelectionSeries(
  dataset: PublicDataset,
  f: UrlFilterState,
): {
  mode: GroupMode;
  unavailable: MetricId[];
  groups: LayoutGroup<SelectionSeries>[];
} | null {
  if (f.metrics.length < 2) return null;
  const per = f.metrics.map((id) => ({
    id,
    points: selectionFor(dataset, { ...f, metric: id }).points,
  }));
  return {
    mode: f.cmode,
    unavailable: per.filter((s) => !s.points.some((p) => p.value !== null)).map((s) => s.id),
    groups: layoutGroups(per, f.cmode),
  };
}
