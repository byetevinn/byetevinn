import {
  METRICS,
  RELATIONS,
  recordKey,
  recordSpan,
  type MetricId,
  type PublicDataset,
  type PublicRecord,
} from '@byetevinn/contracts';
import { hiddenCells, type Marks } from './marks.js';
import {
  CODE_VOLUME_METRICS,
  isExemptFromSmallCountSuppression,
  type ResolvedPolicy,
  type SuppressionEvidence,
} from './policy.js';

const hidden = (r: PublicRecord): PublicRecord => ({
  ...r,
  status: 'suppressed',
  value: null,
  periods: [],
  tieCount: 0,
});

const small = (
  r: PublicRecord,
  min: number,
  synthetic: boolean,
  evidence?: SuppressionEvidence,
): boolean => {
  if (r.value === null) return false;
  if (CODE_VOLUME_METRICS.has(r.metric) && !synthetic) {
    const c = evidence?.contributors?.get(recordKey(r));
    return c === undefined || (c > 0 && c < min);
  }
  const kind = METRICS[r.metric];
  return (
    (kind === 'count' || kind === 'signed') && Math.abs(r.value) > 0 && Math.abs(r.value) < min
  );
};

/** Relation partners of a metric (including itself): hiding one demands hiding the others. */
const group = (id: MetricId): MetricId[] => [
  ...new Set([id, ...RELATIONS.filter((r) => r.includes(id)).flat()]),
];

/**
 * A record is hidden when its value is small, when it was hidden in the previous snapshot, or
 * when any hidden cell of the same metric (or a relation partner) overlaps the period it points
 * at: the record would otherwise equal or bound a value that was suppressed. Records of related
 * metrics in the same window and granularity are hidden together.
 */
export function suppressRecords(
  data: PublicDataset,
  marks: Marks,
  policy: ResolvedPolicy,
  previous?: PublicDataset,
  evidence?: SuppressionEvidence,
): PublicRecord[] {
  const cells = hiddenCells(data, marks);
  const before = new Map((previous?.records ?? []).map((r) => [recordKey(r), r.status]));
  const exposes = (r: PublicRecord): boolean =>
    r.periods.some((p) => {
      const span = recordSpan(p);
      return group(r.metric).some((id) =>
        (cells.get(id) ?? []).some((c) => c.start <= span.end && span.start <= c.end),
      );
    });
  const bad = new Set(
    data.records
      .filter((r) => {
        if (r.status === 'suppressed') return true;
        if (!data.synthetic && r.granularity === 'day' && data.granularity.day !== 'available')
          return true;
        if (exposes(r)) return true;
        if (isExemptFromSmallCountSuppression(r.metric, policy)) return false;
        return (
          small(r, policy.minCount, data.synthetic, evidence) ||
          before.get(recordKey(r)) === 'suppressed'
        );
      })
      .map((r) => recordKey(r)),
  );
  const scope = (r: PublicRecord): string => recordKey(r).split('|').slice(1).join('|');
  const badScopes = new Set(
    data.records
      .filter((r) => bad.has(recordKey(r)))
      .flatMap((r) => group(r.metric).map((m) => `${m}|${scope(r)}`)),
  );
  return data.records.map((r) =>
    bad.has(recordKey(r)) || badScopes.has(`${r.metric}|${scope(r)}`) ? hidden(r) : r,
  );
}
