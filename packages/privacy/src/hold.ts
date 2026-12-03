import {
  DERIVATIONS,
  METRICS,
  RELATIONS,
  definedMetrics,
  periodKey,
  recordKey,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import { mark, type Marks } from './marks.js';
import type { ResolvedPolicy } from './policy.js';

type Metrics = PublicDataset['periods'][number]['metrics'];
type Value = NonNullable<Metrics[MetricId]>;

const numeric = (v: Value | undefined): v is Value & { value: number } =>
  v !== undefined &&
  typeof v.value === 'number' &&
  (v.status === 'observed' || v.status === 'partial');

/** A change smaller than `minCount` between two published snapshots would reveal a small increment. */
function smallChange(kind: string, now: Value | undefined, before: Value | undefined, min: number) {
  if (kind !== 'count' && kind !== 'signed') return false;
  if (!numeric(now) || !numeric(before) || now.status !== before.status) return false;
  const delta = Math.abs(now.value - before.value);
  return delta > 0 && delta < min;
}

function holdMetrics(
  now: Metrics,
  before: Metrics,
  min: number,
): { metrics: Metrics; unresolved: MetricId[] } {
  const out: Metrics = { ...now };
  const held = new Set<MetricId>();
  for (const [id, v] of definedMetrics(now)) {
    if (smallChange(METRICS[id], v, before[id], min)) held.add(id);
  }
  // Relation members move together: a held member alone would be recoverable by difference.
  for (const rel of RELATIONS) {
    if (rel.some((id) => held.has(id))) rel.forEach((id) => held.add(id));
  }
  const unresolved: MetricId[] = [];
  for (const id of held) {
    const prev = before[id];
    if (now[id] === undefined) continue;
    if (prev !== undefined && prev.status === now[id]!.status)
      (out as Record<string, unknown>)[id] = prev;
    else unresolved.push(id);
  }
  for (const d of DERIVATIONS) {
    if (now[d.derived] === undefined || !d.from.some((id) => held.has(id))) continue;
    const prev = before[d.derived];
    if (prev !== undefined && prev.status === now[d.derived]!.status)
      (out as Record<string, unknown>)[d.derived] = prev;
    else unresolved.push(d.derived);
  }
  return { metrics: out, unresolved };
}

/**
 * Deferred disclosure: when a cell or record moved by fewer than `minCount` since the previous
 * published snapshot, the previous value is republished (it moves once the change accumulates).
 * Cells that cannot be held coherently are returned as extra suppression marks. Incoherence the
 * hold may create between related published cells is rejected by the contract validation, which
 * blocks publication rather than leaking.
 */
export function holdSmallChanges(
  data: PublicDataset,
  previous: PublicDataset,
  policy: ResolvedPolicy,
): { data: PublicDataset; extra: Marks } {
  const extra: Marks = new Set();
  const before = new Map(previous.periods.map((r) => [periodKey(r.period), r]));
  const periods = data.periods.map((rec) => {
    const prev = before.get(periodKey(rec.period));
    if (!prev) return rec;
    const { metrics, unresolved } = holdMetrics(rec.metrics, prev.metrics, policy.minCount);
    for (const id of unresolved) extra.add(mark(periodKey(rec.period), id));
    return { ...rec, metrics };
  });
  const prevRecords = new Map(previous.records.map((r) => [recordKey(r), r]));
  const records = data.records.map((r) => {
    const prev = prevRecords.get(recordKey(r));
    if (!prev || prev.status !== r.status || prev.value === null || r.value === null) return r;
    const delta = Math.abs(r.value - prev.value);
    const live = r.status === 'observed' || r.status === 'incomplete';
    return live && delta > 0 && delta < policy.minCount ? prev : r;
  });
  return { data: { ...data, periods, records }, extra };
}
