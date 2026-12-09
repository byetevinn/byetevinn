import {
  ADDITIVE,
  RELATIONS,
  definedMetrics,
  localDate,
  periodInterval,
  periodKey,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import {
  CODE_VOLUME_METRICS,
  type DisclosedHistory,
  type ResolvedPolicy,
  type SuppressionEvidence,
} from './policy.js';

export type PreviousStateKind = 'first-publication' | 'invalidated' | 'dataset';

export type Marks = Set<string>;
export const mark = (period: string, id: MetricId): string => `${period}|${id}`;

export type Rec = PublicDataset['periods'][number];
export interface Cell {
  key: string;
  start: string;
  end: string;
}

const ADDITIVE_SET: ReadonlySet<MetricId> = new Set(ADDITIVE);

export const cellsOf = (rec: Rec, today: string): Cell => {
  const iv = periodInterval(rec.period);
  const end =
    rec.period.granularity === 'history'
      ? today
      : iv.start <= today && iv.end > today
        ? today
        : iv.end;
  return { key: periodKey(rec.period), start: iv.start, end };
};

export const overlaps = (a: Cell, b: Cell): boolean => a.start <= b.end && b.start <= a.end;
export const strictlyInside = (b: Cell, a: Cell): boolean =>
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

function wasDisclosed(v: { status: string; value: number | null } | undefined): boolean {
  return (
    v !== undefined && v.status !== 'suppressed' && v.status !== 'unavailable' && v.value !== null
  );
}

function relationGroup(id: MetricId): readonly MetricId[] {
  for (const rel of RELATIONS) {
    if (rel.includes(id)) return rel;
  }
  return [id];
}

function isHistoryComplete(
  previousKind: PreviousStateKind,
  previous: PublicDataset | undefined,
  history: DisclosedHistory | undefined,
): boolean {
  if (previousKind === 'first-publication') {
    return history ? history.complete : true;
  }
  if (!history?.complete) return false;
  if (previousKind === 'dataset' && previous) {
    const byKey = new Map(history.periods.map((p) => [p.key, new Set(p.metrics)]));
    for (const prevRec of previous.periods) {
      const pKey = periodKey(prevRec.period);
      const recorded = byKey.get(pKey);
      for (const [mId, val] of definedMetrics(prevRec.metrics)) {
        if (wasDisclosed(val) && !recorded?.has(mId)) return false;
      }
    }
  }
  return true;
}

/**
 * A parent aggregate (year/history) with suppressed children is safe to publish only when:
 * 1) direct children form a complete disjoint partition of the parent with `metrics[id]` defined,
 * 2) accumulated disclosure history is complete (or the parent itself was already disclosed at the
 *    exact same value in `previous`),
 * 3) at least 2 direct children were truly never disclosed (neither in `previous` nor in
 *    `disclosedHistory`, including relation partners),
 * 4) no non-child period (current, in `previous`, or in `disclosedHistory`) straddles a
 *    suppressed/published boundary, and
 * 5) distinct contributors (or non-null counts over truly hidden children) reach `minCount`.
 */
export function isSafeParentAggregate(
  data: PublicDataset,
  parentIdx: number,
  cells: readonly Cell[],
  id: MetricId,
  marks: Marks,
  policy: ResolvedPolicy,
  evidence?: SuppressionEvidence,
  previous?: PublicDataset,
  previousKind: PreviousStateKind = previous ? 'dataset' : 'first-publication',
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

  const prevByKey = new Map((previous?.periods ?? []).map((p) => [periodKey(p.period), p]));
  const history = evidence?.disclosedHistory;
  const complete = isHistoryComplete(previousKind, previous, history);
  if (!complete) {
    const prevParent = prevByKey.get(parentCell.key)?.metrics[id];
    const curParent = rec.metrics[id];
    const sameAlreadyDisclosed =
      previousKind === 'dataset' &&
      wasDisclosed(prevParent) &&
      curParent !== undefined &&
      prevParent?.value === curParent.value;
    if (!sameAlreadyDisclosed) return false;
  }

  const group = relationGroup(id);
  const disclosedKeys = new Set<string>();
  for (const prevRec of previous?.periods ?? []) {
    const k = periodKey(prevRec.period);
    if (group.some((m) => wasDisclosed(prevRec.metrics[m]))) disclosedKeys.add(k);
  }
  for (const entry of history?.periods ?? []) {
    if (group.some((m) => entry.metrics.includes(m))) disclosedKeys.add(entry.key);
  }

  const trulyHidden = suppressedChildren.filter((idx) => !disclosedKeys.has(cells[idx]!.key));
  if (trulyHidden.length < 2) return false;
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
  const prevToday = previous ? localDate(previous.generatedAt) : null;
  for (const prevRec of previous?.periods ?? []) {
    const pKey = periodKey(prevRec.period);
    if (pKey === parentCell.key || !group.some((m) => wasDisclosed(prevRec.metrics[m]))) continue;
    const pCell = cellsOf(prevRec, prevToday!);
    if (strictlyInside(parentCell, pCell)) continue;
    if (trulyHidden.some((cIdx) => overlaps(pCell, cells[cIdx]!))) return false;
  }
  for (const entry of history?.periods ?? []) {
    if (entry.key === parentCell.key || !group.some((m) => entry.metrics.includes(m))) continue;
    if (strictlyInside(parentCell, entry)) continue;
    if (trulyHidden.some((cIdx) => overlaps(entry, cells[cIdx]!))) return false;
  }
  if (CODE_VOLUME_METRICS.has(id) && !data.synthetic) {
    if (!evidence?.contributors) return false;
    let contribSum = 0;
    for (const idx of trulyHidden) {
      const c = evidence.contributors.get(mark(cells[idx]!.key, id));
      if (c === undefined) return false;
      contribSum += c;
    }
    return contribSum >= policy.minCount;
  }
  const vals = trulyHidden.map((idx) => data.periods[idx]!.metrics[id]?.value ?? null);
  if (vals.every((v) => v !== null)) {
    return vals.reduce<number>((sum, v) => sum + Math.abs(v!), 0) >= policy.minCount;
  }
  return trulyHidden.length >= policy.minCount;
}
