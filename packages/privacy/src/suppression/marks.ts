import {
  ADDITIVE,
  DERIVATIONS,
  METRICS,
  RELATIONS,
  localDate,
  periodInterval,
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

export type Marks = Set<string>;
export const mark = (period: string, id: MetricId): string => `${period}|${id}`;

type Rec = PublicDataset['periods'][number];
interface Cell {
  key: string;
  start: string;
  end: string;
}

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

const ADDITIVE_SET: ReadonlySet<MetricId> = new Set(ADDITIVE);

const cellsOf = (rec: Rec, today: string): Cell => {
  const iv = periodInterval(rec.period);
  const end =
    rec.period.granularity === 'history'
      ? today
      : iv.start <= today && iv.end > today
        ? today
        : iv.end;
  return { key: periodKey(rec.period), start: iv.start, end };
};

const overlaps = (a: Cell, b: Cell): boolean => a.start <= b.end && b.start <= a.end;
const strictlyInside = (b: Cell, a: Cell): boolean =>
  a.start <= b.start && b.end <= a.end && (a.start !== b.start || a.end !== b.end);

function directChildren(data: PublicDataset, parent: Rec, cells: readonly Cell[]): number[] {
  const p = parent.period;
  if (p.granularity === 'year') {
    const prefix = `${p.year}-`;
    return data.periods
      .map((r, idx) =>
        r.period.granularity === 'month' && r.period.month.startsWith(prefix) ? idx : -1,
      )
      .filter((idx) => idx >= 0);
  }
  if (p.granularity === 'history') {
    const parentCell = cells[data.periods.indexOf(parent)]!;
    return data.periods
      .map((r, idx) =>
        r.period.granularity === 'year' && overlaps(cells[idx]!, parentCell) ? idx : -1,
      )
      .filter((idx) => idx >= 0);
  }
  return [];
}

function expectedChildCount(parent: Rec, parentCell: Cell): number {
  if (parent.period.granularity === 'year') {
    const startMonth = Number(parentCell.start.slice(5, 7));
    const endMonth = Number(parentCell.end.slice(5, 7));
    return endMonth >= startMonth ? endMonth - startMonth + 1 : 0;
  }
  if (parent.period.granularity === 'history') {
    const startYear = Number(parentCell.start.slice(0, 4));
    const endYear = Number(parentCell.end.slice(0, 4));
    return endYear >= startYear ? endYear - startYear + 1 : 0;
  }
  return 0;
}

/**
 * A parent aggregate (year/history) with suppressed children is safe to publish only when:
 * 1) direct children form a complete disjoint partition of the parent with `metrics[id]` defined,
 * 2) at least 2 direct children are suppressed,
 * 3) no non-child period straddles a suppressed/published boundary, and
 * 4) distinct contributors (or non-null counts over disjoint children) reach `minCount`.
 */
function isSafeParentAggregate(
  data: PublicDataset,
  parentIdx: number,
  cells: readonly Cell[],
  id: MetricId,
  marks: Marks,
  policy: ResolvedPolicy,
  evidence?: SuppressionEvidence,
): boolean {
  if (!ADDITIVE_SET.has(id)) return false;
  const rec = data.periods[parentIdx]!;
  const parentCell = cells[parentIdx]!;
  const children = directChildren(data, rec, cells);
  const expected = expectedChildCount(rec, parentCell);
  if (expected === 0 || children.length !== expected) return false;
  if (children.some((idx) => data.periods[idx]!.metrics[id] === undefined)) return false;
  const childSet = new Set(children);
  const suppressedChildren = children.filter((idx) => marks.has(mark(cells[idx]!.key, id)));
  if (suppressedChildren.length < 2) return false;
  for (let j = 0; j < data.periods.length; j++) {
    if (j === parentIdx || childSet.has(j)) continue;
    if (data.periods[j]!.metrics[id] === undefined) continue;
    if (!overlaps(parentCell, cells[j]!) || strictlyInside(parentCell, cells[j]!)) continue;
    if (marks.has(mark(cells[j]!.key, id))) {
      const covered = suppressedChildren.some((cIdx) => strictlyInside(cells[j]!, cells[cIdx]!));
      if (!covered) return false;
    } else if (suppressedChildren.some((cIdx) => overlaps(cells[j]!, cells[cIdx]!))) {
      return false;
    }
  }
  if (CODE_VOLUME_METRICS.has(id) && !data.synthetic) {
    if (!evidence?.contributors) return false;
    let contribSum = 0;
    for (const idx of suppressedChildren) {
      const c = evidence.contributors.get(mark(cells[idx]!.key, id));
      if (c === undefined) return false;
      contribSum += c;
    }
    return contribSum >= policy.minCount;
  }
  const vals = suppressedChildren.map((idx) => data.periods[idx]!.metrics[id]?.value ?? null);
  if (vals.every((v) => v !== null)) {
    return vals.reduce<number>((sum, v) => sum + Math.abs(v!), 0) >= policy.minCount;
  }
  return suppressedChildren.length >= policy.minCount;
}

/** One propagation pass; returns true when something was added. */
export function propagate(
  data: PublicDataset,
  marks: Marks,
  policy: ResolvedPolicy,
  evidence?: SuppressionEvidence,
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
      if (exposed && !isSafeParentAggregate(data, i, cells, id, marks, policy, evidence)) {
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
