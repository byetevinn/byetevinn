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
import {
  CODE_VOLUME_METRICS,
  isExemptFromSmallCountSuppression,
  type ResolvedPolicy,
  type SuppressionEvidence,
} from './policy.js';

type Metrics = PublicDataset['periods'][number]['metrics'];
type Value = NonNullable<Metrics[MetricId]>;

/** Numeric value a cell exposes, whatever its status (observed, partial, incomplete lower bound, zero). */
const live = (v: Value | undefined): number | null =>
  v !== undefined &&
  typeof v.value === 'number' &&
  (v.status === 'observed' ||
    v.status === 'partial' ||
    v.status === 'incomplete' ||
    v.status === 'zero')
    ? v.value
    : null;

/**
 * A change smaller than `minCount` between two published snapshots would reveal a small increment,
 * even when the cell changed status in between (observed, partial, incomplete, zero are one family).
 */
function smallChange(kind: string, now: Value | undefined, before: Value | undefined, min: number) {
  if (kind !== 'count' && kind !== 'signed') return false;
  const [a, b] = [live(now), live(before)];
  if (a === null || b === null) return false;
  const delta = Math.abs(a - b);
  return delta > 0 && delta < min;
}

/** The previous number under the status the cell has now (so the period/status coherence holds). */
function held(now: Value, prev: Value): Value {
  const value = (prev as { value: number }).value;
  if (now.status === 'partial') return { status: 'partial', value };
  if (now.status === 'incomplete') return { status: 'incomplete', value };
  return value === 0 ? { status: 'zero', value: 0 } : { status: 'observed', value };
}

function holdMetrics(
  now: Metrics,
  before: Metrics,
  pKey: string,
  policy: ResolvedPolicy,
  synthetic: boolean,
  extra: Marks,
  evidence?: SuppressionEvidence,
): Metrics {
  const out: Metrics = { ...now };
  const hold = new Set<MetricId>();
  for (const [id, v] of definedMetrics(now)) {
    if (isExemptFromSmallCountSuppression(id, policy)) continue;
    const prev = before[id];
    const [a, b] = [live(v), live(prev)];
    if (a === null || b === null || a === b) continue;
    if (CODE_VOLUME_METRICS.has(id) && !synthetic) {
      const d = evidence?.deltaEvents?.get(mark(pKey, id));
      if (d === undefined || (d > 0 && d < policy.minCount)) hold.add(id);
    } else if (evidence?.deltaEvents?.has(mark(pKey, id))) {
      const d = evidence.deltaEvents.get(mark(pKey, id))!;
      if (d > 0 && d < policy.minCount) hold.add(id);
    } else if (smallChange(METRICS[id], v, prev, policy.minCount)) {
      hold.add(id);
    }
  }
  // Relation members move together: a held member alone would be recoverable by difference.
  for (const rel of RELATIONS) {
    if (rel.some((id) => hold.has(id))) rel.forEach((id) => hold.add(id));
  }
  for (const d of DERIVATIONS) {
    if (d.from.some((id) => hold.has(id))) hold.add(d.derived);
  }
  for (const id of hold) {
    const [cur, prev] = [now[id], before[id]];
    const prevVal = live(prev);
    if (cur !== undefined && prev !== undefined && live(cur) !== null && prevVal !== null) {
      if (
        id === 'activeDays' &&
        prevVal === 0 &&
        ((live(out.commitsObserved) ?? 0) > 0 || live(out.avgCommitsPerActiveDay) !== null)
      ) {
        extra.add(mark(pKey, id));
      } else {
        (out as Record<string, unknown>)[id] = held(cur, prev);
      }
    }
  }
  return out;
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
  evidence?: SuppressionEvidence,
): { data: PublicDataset; extra: Marks } {
  const before = new Map(previous.periods.map((r) => [periodKey(r.period), r]));
  const extra: Marks = new Set<string>();
  const periods = data.periods.map((rec) => {
    const key = periodKey(rec.period);
    const prev = before.get(key);
    return prev
      ? {
          ...rec,
          metrics: holdMetrics(
            rec.metrics,
            prev.metrics,
            key,
            policy,
            data.synthetic,
            extra,
            evidence,
          ),
        }
      : rec;
  });
  const prevRecords = new Map(previous.records.map((r) => [recordKey(r), r]));
  const records = data.records.map((r) => {
    if (isExemptFromSmallCountSuppression(r.metric, policy)) return r;
    const prev = prevRecords.get(recordKey(r));
    const family = (x: typeof r): boolean => x.status === 'observed' || x.status === 'incomplete';
    if (!prev || !family(prev) || !family(r) || prev.value === null || r.value === null) return r;
    if (r.value === prev.value) return r;
    const rk = recordKey(r);
    if (CODE_VOLUME_METRICS.has(r.metric) && !data.synthetic) {
      const d = evidence?.deltaEvents?.get(rk);
      return d === undefined || (d > 0 && d < policy.minCount)
        ? { ...prev, status: r.status, coverage: r.coverage }
        : r;
    }
    const delta = Math.abs(r.value - prev.value);
    return delta > 0 && delta < policy.minCount
      ? { ...prev, status: r.status, coverage: r.coverage }
      : r;
  });
  return {
    data: {
      ...data,
      periods,
      records,
      languages: policy.ownCountsAuthorized ? data.languages : holdLanguages(data, previous),
    },
    extra,
  };
}

/** Language shares move only when the change reaches 2 points (never beyond 100% per basis). */
function holdLanguages(data: PublicDataset, previous: PublicDataset): PublicDataset['languages'] {
  const before = new Map(previous.languages.map((l) => [`${l.basis}|${l.language}`, l.percent]));
  const next = data.languages.map((l) => {
    const old = before.get(`${l.basis}|${l.language}`);
    return old !== undefined && Math.abs(old - l.percent) < 2 ? { ...l, percent: old } : l;
  });
  for (const basis of ['repository-bytes', 'observed-changes'] as const) {
    const total = next.filter((l) => l.basis === basis).reduce((a, l) => a + l.percent, 0);
    if (total > 100) return data.languages;
  }
  return next;
}
