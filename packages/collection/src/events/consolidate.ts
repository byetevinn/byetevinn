import { canonical } from './canon-helper.js';
import type { NormalizedEvent } from './events.js';
import {
  mergeEventAttributes,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
  type LegacyIssueCloseTarget,
  type MergeContext,
} from './merge-attributes.js';

export {
  mergeEventAttributes,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
  type LegacyIssueCloseTarget,
  type MergeContext,
  type SourceResolutionProof,
} from './merge-attributes.js';

const SHA_TAIL = /([0-9a-f]{40})$/i;
const LEGACY_ISSUE_NID = /^\d{1,12}$/;

const resolveTarget = (v: string | LegacyIssueCloseTarget): LegacyIssueCloseTarget =>
  typeof v === 'string' ? { canonicalId: v } : v;

const isLegacyObjectIssueCloseId = (id: string): boolean =>
  LEGACY_ISSUE_NID.test(id.slice(id.lastIndexOf(':') + 1));

const commitShaOf = (e: NormalizedEvent): string | null =>
  e.kind === 'commit.authored' ? (SHA_TAIL.exec(e.id)?.[1]?.toLowerCase() ?? null) : null;

const sortEventsDeterministic = (events: readonly NormalizedEvent[]): NormalizedEvent[] =>
  [...events].sort(
    (a, b) =>
      a.id.localeCompare(b.id) ||
      a.updatedAt.localeCompare(b.updatedAt) ||
      canonical(a).localeCompare(canonical(b)),
  );

/**
 * Plans an idempotent, order-independent consolidation of `incomingEvents` onto `baseEvents`.
 * Preserves RN02 authorship/action separation, fails closed on unresolved conflicts, and
 * preserves private evidence for `official` vs `official-public` divergences.
 */
export function planCanonicalConsolidation(
  baseEvents: readonly NormalizedEvent[],
  incomingEvents: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): ConsolidationPlan {
  const preferPublicOfficial = opts.preferPublicOfficial ?? true;
  const legacyMap = opts.legacyIssueCloseMap ?? new Map<string, string | LegacyIssueCloseTarget>();
  const ambiguousIds = opts.ambiguousIssueCloseIds ?? new Set<string>();
  const lockedIds = new Set<string>(opts.openConflictIds ?? []);
  for (const id of ambiguousIds) lockedIds.add(id);
  const resolvedConflicts = opts.resolvedConflicts;
  const mergeCtx: MergeContext = {
    openConflictIds: lockedIds,
    ...(resolvedConflicts !== undefined && { resolvedConflicts }),
  };
  const resolvedCanonicalIds = new Set<string>();
  for (const v of legacyMap.values()) resolvedCanonicalIds.add(resolveTarget(v).canonicalId);

  const conflicts: ConsolidationConflict[] = [];
  const equivalence: EquivalenceSummary = { resolved: 0, unmatchedLegacy: 0, ambiguous: 0 };
  const stats = {
    identical: 0,
    enriched: 0,
    updated: 0,
    inserted: 0,
    deduplicated: 0,
    partitionMoved: 0,
  };

  const baseById = new Map<string, NormalizedEvent>(baseEvents.map((e) => [e.id, e]));
  const working = new Map<string, NormalizedEvent>(baseEvents.map((e) => [e.id, e]));
  const removals = new Map<string, { id: string; occurredAt: string }>();

  const recordConflicts = (cs: ConsolidationConflict[]): void => {
    for (const c of cs) {
      conflicts.push(c);
      if (
        c.kind === 'source-class' ||
        c.kind === 'source-ref' ||
        c.kind === 'unresolved-equivalence'
      ) {
        lockedIds.add(c.id);
      }
    }
  };

  for (const raw of sortEventsDeterministic(incomingEvents)) {
    const mapped =
      raw.kind === 'issue.closed.authored' && legacyMap.has(raw.id)
        ? resolveTarget(legacyMap.get(raw.id)!)
        : undefined;
    const candidate: NormalizedEvent = mapped
      ? {
          ...raw,
          id: mapped.canonicalId,
          ...(mapped.occurredAt !== undefined && { occurredAt: mapped.occurredAt }),
        }
      : raw;

    if (mapped && mapped.canonicalId !== raw.id) {
      equivalence.resolved++;
      if (baseById.has(raw.id)) {
        const legacy = baseById.get(raw.id)!;
        removals.set(legacy.id, { id: legacy.id, occurredAt: legacy.occurredAt });
        working.delete(raw.id);
        stats.deduplicated++;
      }
    }

    const prev = working.get(candidate.id);
    if (!prev) {
      if (lockedIds.has(candidate.id)) {
        const { merged, conflicts: c } = mergeEventAttributes(candidate, candidate, mergeCtx);
        recordConflicts(c);
        working.set(candidate.id, merged);
      } else {
        working.set(candidate.id, candidate);
      }
      continue;
    }
    const { merged, conflicts: c } = mergeEventAttributes(prev, candidate, mergeCtx);
    recordConflicts(c);
    working.set(candidate.id, merged);
  }

  for (const [legacyId, rawTarget] of [...legacyMap.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const legacy = working.get(legacyId);
    if (!legacy) continue;
    const target = resolveTarget(rawTarget);
    equivalence.resolved++;
    const remapped: NormalizedEvent = {
      ...legacy,
      id: target.canonicalId,
      ...(target.occurredAt !== undefined && { occurredAt: target.occurredAt }),
    };
    const canon = working.get(target.canonicalId);
    if (canon) {
      const { merged, conflicts: c } = mergeEventAttributes(canon, remapped, mergeCtx);
      recordConflicts(c);
      working.set(target.canonicalId, merged);
    } else {
      working.set(target.canonicalId, remapped);
    }
    working.delete(legacyId);
    if (baseById.has(legacyId)) {
      const b = baseById.get(legacyId)!;
      removals.set(legacyId, { id: legacyId, occurredAt: b.occurredAt });
      stats.deduplicated++;
    }
  }

  if (resolvedConflicts) {
    for (const id of [...resolvedConflicts.keys()].sort()) {
      const cur = working.get(id);
      if (!cur) continue;
      const { merged, conflicts: c } = mergeEventAttributes(cur, cur, mergeCtx);
      recordConflicts(c);
      working.set(id, merged);
    }
  }

  const failCloseEquivalence = (id: string, e: NormalizedEvent, detail: string): void => {
    if (e.sourceClass !== 'third-party') working.set(id, { ...e, sourceClass: 'unknown' });
    recordConflicts([
      {
        kind: 'unresolved-equivalence',
        id,
        detail,
        evidence: { occurredAt: e.occurredAt, sourceClass: e.sourceClass, sourceRef: e.sourceRef },
      },
    ]);
  };

  for (const [id, e] of [...working.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (e.kind !== 'issue.closed.authored') continue;
    if (ambiguousIds.has(id)) {
      equivalence.ambiguous++;
      failCloseEquivalence(
        id,
        e,
        'ambiguous issue.closed.authored object/timeline correspondence (fail-closed)',
      );
    } else if (
      e.sourceId.startsWith('account:') &&
      !resolvedCanonicalIds.has(id) &&
      isLegacyObjectIssueCloseId(id)
    ) {
      equivalence.unmatchedLegacy++;
      failCloseEquivalence(id, e, 'unmatched legacy issue.closed.authored object id (fail-closed)');
    }
  }

  if (preferPublicOfficial) {
    const publicByDay = new Map<string, NormalizedEvent>();
    for (const e of working.values()) {
      if (e.kind === 'contribution.official' && e.sourceId.startsWith('official-public:')) {
        publicByDay.set(e.day ?? e.occurredAt.slice(0, 10), e);
      }
    }
    for (const [id, e] of [...working.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (e.kind !== 'contribution.official' || !e.sourceId.startsWith('official:')) continue;
      const day = e.day ?? e.occurredAt.slice(0, 10);
      const pub = publicByDay.get(day);
      if (!pub) continue;
      if (e.count !== pub.count) {
        conflicts.push({
          kind: 'official-count',
          id,
          detail: `official:${e.count ?? 0} vs official-public:${pub.count ?? 0} on ${day}`,
          evidence: {
            day,
            publicCount: pub.count ?? 0,
            legacyCount: e.count ?? 0,
            legacyUpdatedAt: e.updatedAt,
          },
        });
      }
      working.delete(id);
      if (baseById.has(id)) {
        const b = baseById.get(id)!;
        removals.set(id, { id, occurredAt: b.occurredAt });
      }
      stats.deduplicated++;
    }
  }

  const bySha = new Map<string, NormalizedEvent[]>();
  for (const e of working.values()) {
    const sha = commitShaOf(e);
    if (sha) bySha.set(sha, [...(bySha.get(sha) ?? []), e]);
  }
  for (const group of bySha.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => {
      const ar = a.sourceId.startsWith('repo:') ? 0 : 1;
      const br = b.sourceId.startsWith('repo:') ? 0 : 1;
      return ar - br || a.id.localeCompare(b.id);
    });
    let primary = group[0]!;
    for (const dup of group.slice(1)) {
      const { merged, conflicts: c } = mergeEventAttributes(primary, dup);
      conflicts.push(...c);
      primary = merged;
      working.delete(dup.id);
      if (baseById.has(dup.id)) {
        const b = baseById.get(dup.id)!;
        removals.set(dup.id, { id: dup.id, occurredAt: b.occurredAt });
      }
      stats.deduplicated++;
    }
    working.set(primary.id, primary);
  }

  const upserts: NormalizedEvent[] = [];
  for (const [id, next] of [...working.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const orig = baseById.get(id);
    if (!orig) {
      upserts.push(next);
      stats.inserted++;
      continue;
    }
    if (canonical(orig) === canonical(next)) {
      stats.identical++;
      continue;
    }
    if (orig.occurredAt.slice(0, 7) !== next.occurredAt.slice(0, 7)) {
      removals.set(id, { id, occurredAt: orig.occurredAt });
      stats.partitionMoved++;
    }
    if (orig.updatedAt === next.updatedAt) stats.enriched++;
    else stats.updated++;
    upserts.push(next);
  }

  return {
    upserts,
    removals: [...removals.values()].sort((a, b) => a.id.localeCompare(b.id)),
    conflicts: [...conflicts].sort(
      (a, b) => a.id.localeCompare(b.id) || a.kind.localeCompare(b.kind),
    ),
    equivalence,
    stats,
  };
}
