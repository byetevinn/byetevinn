import { definedMetrics, periodKey, type MetricId, type PublicDataset } from '@byetevinn/contracts';
import { holdSmallChanges } from './hold.js';
import { initialMarks, mark, propagate } from './marks.js';
import type { PreviousStateKind } from './parent-safety.js';
import type { ResolvedPolicy, SuppressionEvidence } from './policy.js';
import { suppressRecords } from './suppress-records.js';

/** Coarsens the language mix only when own productivity aggregates are not authorized. */
function coarsenLanguages(data: PublicDataset, policy: ResolvedPolicy): PublicDataset['languages'] {
  if (policy.publicOrigin || policy.localOnly || policy.ownCountsAuthorized) return data.languages;
  return data.languages
    .filter((l) => l.percent >= policy.minLanguagePercent)
    .map((l) => ({ ...l, percent: Math.floor(l.percent) }))
    .filter((l) => l.percent > 0);
}

/**
 * Conservative, documented disclosure control (no formal privacy guarantee is claimed): deferred
 * disclosure of small changes, small-count, complementary (relations, derivations, overlapping
 * windows) and snapshot-sticky suppression until a fixed point, then records and languages.
 * Pure; not exported from the package: only the gate calls it.
 */
export function applySuppression(
  input: PublicDataset,
  policy: ResolvedPolicy,
  previous?: PublicDataset,
  evidence?: SuppressionEvidence,
  previousKind: PreviousStateKind = previous ? 'dataset' : 'first-publication',
): PublicDataset {
  const held =
    previous && !(policy.publicOrigin || policy.localOnly)
      ? holdSmallChanges(input, previous, policy, evidence)
      : { data: input, extra: new Set<string>() };
  const data = held.data;
  const marks = initialMarks(data, policy, previous, evidence);
  held.extra.forEach((m) => marks.add(m));
  while (propagate(data, marks, policy, evidence, previous, previousKind)) {
    /* converges: marks only grow and are bounded by the cell count */
  }
  const periods = data.periods.map((rec) => {
    const key = periodKey(rec.period);
    const metrics = Object.fromEntries(
      definedMetrics(rec.metrics).map(([id, v]) => [
        id,
        marks.has(mark(key, id as MetricId)) ? { status: 'suppressed' as const, value: null } : v,
      ]),
    );
    const prs = metrics.prsCreated;
    const mergeSuppressed = metrics.mergeRate?.status === 'suppressed';
    const keepCohort =
      rec.cohortMerged !== undefined &&
      !mergeSuppressed &&
      prs !== undefined &&
      prs.status !== 'suppressed' &&
      prs.status !== 'unavailable' &&
      prs.value !== null;
    return {
      period: rec.period,
      state: rec.state,
      metrics,
      ...(keepCohort && { cohortMerged: rec.cohortMerged }),
    };
  });
  return {
    ...data,
    periods,
    records: suppressRecords(data, marks, policy, previous, evidence),
    languages: coarsenLanguages(data, policy),
  };
}
