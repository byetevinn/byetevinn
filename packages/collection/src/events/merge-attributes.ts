import { canonical } from './canon-helper.js';
import type { NormalizedEvent } from './events.js';

export interface ConsolidationConflict {
  kind: 'source-class' | 'source-ref' | 'official-count' | 'occurred-at' | 'unresolved-equivalence';
  id: string;
  detail: string;
  /** Preserved private observations/provenance for audit without granting public eligibility. */
  evidence?: Record<string, unknown>;
}

export interface EquivalenceSummary {
  resolved: number;
  unmatchedLegacy: number;
  ambiguous: number;
}

export interface ConsolidationPlan {
  upserts: NormalizedEvent[];
  removals: Array<{ id: string; occurredAt: string }>;
  conflicts: ConsolidationConflict[];
  equivalence: EquivalenceSummary;
  stats: {
    identical: number;
    enriched: number;
    updated: number;
    inserted: number;
    deduplicated: number;
    partitionMoved: number;
  };
}

export interface SourceResolutionProof {
  /** Resolved `sourceClass` backed by explicit verification. */
  sourceClass: Exclude<NormalizedEvent['sourceClass'], undefined | 'unknown'>;
  /** Resolved `sourceRef` (required for scoped org/public provenance). */
  sourceRef?: string;
  /** Explicit confirmation that current authorization is valid for this resolution. */
  authorized: boolean;
  /** Private audit reason or proof reference. */
  reason: string;
  /** Optional deterministic resolution timestamp. */
  resolvedAt?: string;
}

export interface LegacyIssueCloseTarget {
  canonicalId: string;
  occurredAt?: string;
}

export interface ConsolidationOptions {
  /** Maps legacy `issue.closed.authored` object-based event IDs to canonical timeline event IDs (or target with timeline timestamp). */
  legacyIssueCloseMap?: ReadonlyMap<string, string | LegacyIssueCloseTarget>;
  /** Legacy `issue.closed.authored` IDs with ambiguous correspondence (kept private, fail-closed). */
  ambiguousIssueCloseIds?: ReadonlySet<string>;
  /** When true (default), `official-public:*` supersedes `official:*` on overlapping days. */
  preferPublicOfficial?: boolean;
  /** Event IDs locked by an open conflict or revocation in durable storage. */
  openConflictIds?: ReadonlySet<string>;
  /** Explicit resolution proofs with current authorization for conflicted events. */
  resolvedConflicts?: ReadonlyMap<string, SourceResolutionProof>;
}

export interface MergeContext {
  openConflictIds?: ReadonlySet<string> | undefined;
  resolvedConflicts?: ReadonlyMap<string, SourceResolutionProof> | undefined;
}

function codeRank(c: NormalizedEvent['code'] | undefined): number {
  if (!c) return 0;
  if (c.filterVersion === 'cf2') return c.filterRevision ? 4 : 3;
  if (c.filterVersion === 'cf1') return 2;
  return 1;
}

function pickCode(a: NormalizedEvent, b: NormalizedEvent): NormalizedEvent['code'] | undefined {
  const ra = codeRank(a.code);
  const rb = codeRank(b.code);
  if (ra !== rb) return rb > ra ? b.code : a.code;
  if (!a.code) return undefined;
  if (a.updatedAt !== b.updatedAt) return b.updatedAt > a.updatedAt ? b.code : a.code;
  return canonical(a.code) <= canonical(b.code) ? a.code : b.code;
}

function hasValidProof(
  proof: SourceResolutionProof | undefined,
  fallbackRef: string | undefined,
): proof is SourceResolutionProof {
  if (!proof || !proof.authorized) return false;
  if (proof.sourceClass === 'org-authorized' && !(proof.sourceRef ?? fallbackRef)) return false;
  return true;
}

function pickSourceClass(
  a: NormalizedEvent,
  b: NormalizedEvent,
  conflicts: ConsolidationConflict[],
  ctx?: MergeContext,
): NormalizedEvent['sourceClass'] | undefined {
  const ca = a.sourceClass;
  const cb = b.sourceClass;
  if (ca === 'third-party') return 'third-party';
  if (cb === 'third-party') {
    const canReclassifyLegacy =
      !b.sourceRef &&
      Boolean(a.sourceRef) &&
      (ca === 'own-personal' || ca === 'org-authorized' || ca === 'third-party-public') &&
      a.updatedAt >= b.updatedAt;
    return canReclassifyLegacy ? ca : 'third-party';
  }

  const proof = ctx?.resolvedConflicts?.get(a.id);
  if (hasValidProof(proof, a.sourceRef ?? b.sourceRef)) return proof.sourceClass;

  if (ctx?.openConflictIds?.has(a.id)) {
    conflicts.push({
      kind: 'source-class',
      id: a.id,
      detail: `${ca ?? 'undefined'} vs ${cb ?? 'undefined'} (locked by unresolved conflict)`,
      evidence: {
        a: { sourceClass: ca, sourceRef: a.sourceRef, updatedAt: a.updatedAt },
        b: { sourceClass: cb, sourceRef: b.sourceRef, updatedAt: b.updatedAt },
      },
    });
    return 'unknown';
  }

  if (!ca) return cb;
  if (!cb || ca === cb) return ca;
  if (ca === 'unknown' || cb === 'unknown') {
    if (a.updatedAt === b.updatedAt) {
      conflicts.push({
        kind: 'source-class',
        id: a.id,
        detail: `${ca} vs ${cb} (same updatedAt, fail-closed)`,
        evidence: {
          a: { sourceClass: ca, sourceRef: a.sourceRef, updatedAt: a.updatedAt },
          b: { sourceClass: cb, sourceRef: b.sourceRef, updatedAt: b.updatedAt },
        },
      });
      return 'unknown';
    }
    const newer = b.updatedAt > a.updatedAt ? cb : ca;
    return newer === 'unknown' ? 'unknown' : newer;
  }
  conflicts.push({
    kind: 'source-class',
    id: a.id,
    detail: `${ca} vs ${cb} (fail-closed)`,
    evidence: {
      a: { sourceClass: ca, sourceRef: a.sourceRef, updatedAt: a.updatedAt },
      b: { sourceClass: cb, sourceRef: b.sourceRef, updatedAt: b.updatedAt },
    },
  });
  return 'unknown';
}

/**
 * Deterministic, order-independent attribute-level merge for two observations of the same logical event.
 * Equal-timestamp ties are ordered by canonical representation; incompatible divergences fail closed.
 */
export function mergeEventAttributes(
  existing: NormalizedEvent,
  incoming: NormalizedEvent,
  ctx?: MergeContext,
): { merged: NormalizedEvent; conflicts: ConsolidationConflict[] } {
  const conflicts: ConsolidationConflict[] = [];
  const sameTs = existing.updatedAt === incoming.updatedAt;
  const [first, second] = sameTs
    ? canonical(existing) <= canonical(incoming)
      ? [existing, incoming]
      : [incoming, existing]
    : existing.updatedAt > incoming.updatedAt
      ? [existing, incoming]
      : [incoming, existing];

  const code = pickCode(first, second);
  const proof = ctx?.resolvedConflicts?.get(existing.id);
  const proofValid = hasValidProof(proof, first.sourceRef ?? second.sourceRef);
  let sourceClass = pickSourceClass(first, second, conflicts, ctx);
  let sourceRef = proofValid
    ? (proof.sourceRef ?? first.sourceRef ?? second.sourceRef)
    : (first.sourceRef ?? second.sourceRef);
  if (!proofValid && first.sourceRef && second.sourceRef && first.sourceRef !== second.sourceRef) {
    conflicts.push({
      kind: 'source-ref',
      id: existing.id,
      detail: 'sourceRef mismatch (fail-closed)',
      evidence: {
        a: {
          sourceRef: first.sourceRef,
          sourceClass: first.sourceClass,
          updatedAt: first.updatedAt,
        },
        b: {
          sourceRef: second.sourceRef,
          sourceClass: second.sourceClass,
          updatedAt: second.updatedAt,
        },
      },
    });
    if (sourceClass !== 'third-party') sourceClass = 'unknown';
    sourceRef = first.sourceRef < second.sourceRef ? first.sourceRef : second.sourceRef;
  }

  let occurredAt = first.occurredAt;
  if (sameTs && first.occurredAt !== second.occurredAt) {
    conflicts.push({
      kind: 'occurred-at',
      id: existing.id,
      detail: `${first.occurredAt} vs ${second.occurredAt} (same updatedAt)`,
      evidence: { a: first.occurredAt, b: second.occurredAt },
    });
    occurredAt = first.occurredAt < second.occurredAt ? first.occurredAt : second.occurredAt;
  }

  const mergedAt = first.mergedAt ?? second.mergedAt;
  const cycleSeconds = first.cycleSeconds ?? second.cycleSeconds;
  const day = first.day ?? second.day;
  let count = first.count ?? second.count;
  if (existing.kind === 'contribution.official' && sameTs && first.count !== second.count) {
    conflicts.push({
      kind: 'official-count',
      id: existing.id,
      detail: `${first.count ?? 0} vs ${second.count ?? 0}`,
      evidence: { a: first.count, b: second.count, day },
    });
    count = Math.min(first.count ?? 0, second.count ?? 0);
  }

  const merged: NormalizedEvent = {
    ...second,
    ...first,
    id: existing.id,
    kind: existing.kind,
    sourceId: existing.sourceId,
    occurredAt,
    updatedAt: first.updatedAt,
    ...(sourceClass !== undefined && { sourceClass }),
    ...(sourceRef !== undefined && { sourceRef }),
    ...(day !== undefined && { day }),
    ...(count !== undefined && { count }),
    ...(mergedAt !== undefined && { mergedAt }),
    ...(cycleSeconds !== undefined && { cycleSeconds }),
    ...(code !== undefined && { code }),
  };
  return { merged, conflicts };
}
