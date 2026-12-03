import {
  METRICS,
  RELATIONS,
  periodKey,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import type { SuppressionPolicy } from './policy.js';

type Marks = Set<string>;
type Entries = Array<[MetricId, { value: number | null; status: string }]>;
const mark = (period: string, id: MetricId): string => `${period}|${id}`;

const parentKey = (p: PublicDataset['periods'][number]['period']): string | null =>
  p.granularity === 'day'
    ? `month:${p.date.slice(0, 7)}`
    : p.granularity === 'month'
      ? `year:${p.month.slice(0, 4)}`
      : null;

function initialMarks(
  data: PublicDataset,
  policy: SuppressionPolicy,
  previous?: PublicDataset,
): Marks {
  const marks: Marks = new Set();
  for (const rec of data.periods) {
    const key = periodKey(rec.period);
    for (const [id, v] of Object.entries(rec.metrics) as Entries) {
      const small =
        METRICS[id] === 'count' && v.value !== null && v.value > 0 && v.value < policy.minCount;
      if (small || v.status === 'suppressed') marks.add(mark(key, id));
    }
  }
  // Snapshot stickiness: a cell hidden in a previously published snapshot stays hidden, so
  // diffing successive snapshots cannot reveal small increments.
  for (const rec of previous?.periods ?? []) {
    const key = periodKey(rec.period);
    for (const [id, v] of Object.entries(rec.metrics) as Entries) {
      if (v.status === 'suppressed') marks.add(mark(key, id));
    }
  }
  return marks;
}

/** One propagation pass; returns true when something was added. */
function propagate(data: PublicDataset, marks: Marks): boolean {
  const before = marks.size;
  for (const rec of data.periods) {
    const key = periodKey(rec.period);
    // Exact relations: hiding one member requires hiding all present members.
    for (const rel of RELATIONS) {
      if (rel.some((id) => marks.has(mark(key, id)))) {
        for (const id of rel) if (rec.metrics[id] !== undefined) marks.add(mark(key, id));
      }
    }
    // Hierarchy: a public total next to a hidden part lets the part be recovered by difference.
    const parent = parentKey(rec.period);
    if (parent) {
      for (const id of Object.keys(rec.metrics) as MetricId[]) {
        if (marks.has(mark(key, id))) marks.add(mark(parent, id));
      }
    }
  }
  return marks.size !== before;
}

/**
 * Applies small-count, complementary (relations, day→month→year) and snapshot-sticky
 * suppression until a fixed point. Pure; not exported from the package: only the gate calls it.
 */
export function applySuppression(
  data: PublicDataset,
  policy: SuppressionPolicy,
  previous?: PublicDataset,
): PublicDataset {
  const marks = initialMarks(data, policy, previous);
  while (propagate(data, marks)) {
    /* converges: marks only grow and are bounded by the cell count */
  }
  return {
    ...data,
    periods: data.periods.map((rec) => {
      const key = periodKey(rec.period);
      const metrics = Object.fromEntries(
        Object.entries(rec.metrics).map(([id, v]) => [
          id,
          marks.has(mark(key, id as MetricId)) ? { status: 'suppressed' as const, value: null } : v,
        ]),
      );
      return { ...rec, metrics };
    }),
  };
}
