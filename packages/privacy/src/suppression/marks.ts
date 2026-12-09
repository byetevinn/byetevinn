import {
  DERIVATIONS,
  METRICS,
  RELATIONS,
  localDate,
  periodKey,
  definedMetrics,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import {
  CODE_VOLUME_METRICS,
  isExemptFromSmallCountSuppression,
  type ResolvedPolicy,
  type SuppressionEvidence,
} from './policy.js';
import {
  cellsOf,
  isSafeParentAggregate,
  mark,
  overlaps,
  strictlyInside,
  type Cell,
  type Marks,
  type PreviousStateKind,
  type Rec,
} from './parent-safety.js';
export { mark, type Marks };

/**
 * Initial hidden cells: small non-zero counts, cells already suppressed in the input, and (for
 * closed periods) cells hidden in the previous snapshot. Open periods are re-evaluated on every
 * snapshot so a live period is not hidden forever by one early small value.
 */
export function initialMarks(
  data: PublicDataset,
  policy: ResolvedPolicy,
  previous?: PublicDataset,
  evidence?: SuppressionEvidence,
): Marks {
  const marks: Marks = new Set();
  for (const rec of data.periods) {
    const key = periodKey(rec.period);
    for (const [id, v] of definedMetrics(rec.metrics)) {
      const k = mark(key, id);
      let small = false;
      if (
        !isExemptFromSmallCountSuppression(id, policy) &&
        v.value !== null &&
        v.status !== 'zero'
      ) {
        if (CODE_VOLUME_METRICS.has(id) && !data.synthetic) {
          const c = evidence?.contributors?.get(k);
          small = c === undefined || (c > 0 && c < policy.minCount);
        } else if (evidence?.contributors !== undefined) {
          const c = evidence.contributors.get(k);
          small =
            c !== undefined
              ? c > 0 && c < policy.minCount
              : METRICS[id] === 'count' && v.value > 0 && v.value < policy.minCount;
        } else {
          small = METRICS[id] === 'count' && v.value > 0 && v.value < policy.minCount;
        }
      }
      if (small || v.status === 'suppressed') marks.add(k);
    }
    // A derived figure whose sources are not published has an unverifiable sample size.
    for (const d of DERIVATIONS) {
      if (
        rec.metrics[d.derived] !== undefined &&
        d.from.some((id) => rec.metrics[id] === undefined)
      )
        marks.add(mark(key, d.derived));
    }
  }
  const currentByKey = new Map(data.periods.map((r) => [periodKey(r.period), r]));
  for (const rec of previous?.periods ?? []) {
    const key = periodKey(rec.period);
    const curRec = currentByKey.get(key);
    if (!curRec || curRec.state === 'partial') continue;
    for (const [id, v] of definedMetrics(rec.metrics)) {
      if (v.status !== 'suppressed' || isExemptFromSmallCountSuppression(id, policy)) continue;
      // Do not perpetuate an overlap-propagated suppression on a closed period that had 0 commits
      // in both snapshots and currently has 0 value (avoids permanent lock on rolling 30d/90d).
      if (
        CODE_VOLUME_METRICS.has(id) &&
        rec.metrics.commitsObserved?.value === 0 &&
        curRec.metrics.commitsObserved?.value === 0 &&
        curRec.metrics[id]?.value === 0
      ) {
        continue;
      }
      marks.add(mark(key, id));
    }
  }
  return marks;
}

/** One propagation pass; returns true when something was added. */
export function propagate(
  data: PublicDataset,
  marks: Marks,
  policy: ResolvedPolicy,
  evidence?: SuppressionEvidence,
  previous?: PublicDataset,
  previousKind: PreviousStateKind = previous ? 'dataset' : 'first-publication',
): boolean {
  const before = marks.size;
  const today = localDate(data.generatedAt);
  const cells = data.periods.map((rec) => cellsOf(rec, today));
  data.periods.forEach((rec, i) => {
    const key = cells[i]!.key;
    for (const rel of RELATIONS) {
      if (rel.some((id) => marks.has(mark(key, id)))) {
        for (const id of rel) if (rec.metrics[id] !== undefined) marks.add(mark(key, id));
      }
    }
    // A derived figure (average, rate, median) recovers its hidden sources.
    for (const d of DERIVATIONS) {
      if (rec.metrics[d.derived] !== undefined && d.from.some((id) => marks.has(mark(key, id))))
        marks.add(mark(key, d.derived));
    }
  });
  if (policy.publicOrigin || policy.localOnly) return marks.size !== before;
  // Totals and overlapping windows: evaluate bottom-up (day -> month -> year -> history) so
  // parent safety checks see all suppressed children before deciding on the parent.
  const granOrder: Record<Rec['period']['granularity'], number> = {
    day: 0,
    custom: 1,
    rolling: 1,
    month: 2,
    year: 3,
    history: 4,
  };
  const order = data.periods
    .map((_, i) => i)
    .sort(
      (a, b) =>
        granOrder[data.periods[a]!.period.granularity] -
        granOrder[data.periods[b]!.period.granularity],
    );
  for (const i of order) {
    const rec = data.periods[i]!;
    for (const id of Object.keys(rec.metrics) as MetricId[]) {
      if (
        rec.metrics[id] === undefined ||
        marks.has(mark(cells[i]!.key, id)) ||
        isExemptFromSmallCountSuppression(id, policy)
      )
        continue;
      const exposed = data.periods.some((other, j) => {
        return (
          j !== i &&
          other.metrics[id] !== undefined &&
          marks.has(mark(cells[j]!.key, id)) &&
          overlaps(cells[i]!, cells[j]!) &&
          !strictlyInside(cells[i]!, cells[j]!)
        );
      });
      if (
        exposed &&
        !isSafeParentAggregate(data, i, cells, id, marks, policy, evidence, previous, previousKind)
      ) {
        marks.add(mark(cells[i]!.key, id));
      }
    }
  }
  return marks.size !== before;
}

export function hiddenCells(data: PublicDataset, marks: Marks): Map<string, Cell[]> {
  const byMetric = new Map<string, Cell[]>();
  const today = localDate(data.generatedAt);
  for (const rec of data.periods) {
    const cell = cellsOf(rec, today);
    for (const id of Object.keys(rec.metrics)) {
      if (!marks.has(mark(cell.key, id as MetricId))) continue;
      byMetric.set(id, [...(byMetric.get(id) ?? []), cell]);
    }
  }
  return byMetric;
}
