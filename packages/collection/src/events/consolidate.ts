import { canonical } from './canon-helper.js';
import type { NormalizedEvent } from './events.js';
import {
  mergeEventAttributes,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
} from './merge-attributes.js';

export {
  mergeEventAttributes,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
} from './merge-attributes.js';

const SHA_TAIL = /([0-9a-f]{40})$/i;

function commitShaOf(e: NormalizedEvent): string | null {
  if (e.kind !== 'commit.authored') return null;
  const m = SHA_TAIL.exec(e.id);
  return m ? m[1]!.toLowerCase() : null;
}

function sortEventsDeterministic(events: readonly NormalizedEvent[]): NormalizedEvent[] {
  return [...events].sort(
    (a, b) =>
      a.id.localeCompare(b.id) ||
      a.updatedAt.localeCompare(b.updatedAt) ||
      canonical(a).localeCompare(canonical(b)),
  );
}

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
  const legacyMap = opts.legacyIssueCloseMap ?? new Map<string, string>();
  const ambiguousIds = opts.ambiguousIssueCloseIds ?? new Set<string>();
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

  for (const raw of sortEventsDeterministic(incomingEvents)) {
    const targetId =
      raw.kind === 'issue.closed.authored' && legacyMap.has(raw.id)
        ? legacyMap.get(raw.id)!
        : raw.id;
    const candidate: NormalizedEvent = targetId === raw.id ? raw : { ...raw, id: targetId };

    if (targetId !== raw.id) {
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
      working.set(candidate.id, candidate);
      continue;
    }
    const { merged, conflicts: c } = mergeEventAttributes(prev, candidate);
    conflicts.push(...c);
    working.set(candidate.id, merged);
  }

  for (const [legacyId, canonicalId] of [...legacyMap.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const legacy = working.get(legacyId);
    if (!legacy) continue;
    equivalence.resolved++;
    const canon = working.get(canonicalId);
    if (canon) {
      const { merged, conflicts: c } = mergeEventAttributes(canon, { ...legacy, id: canonicalId });
      conflicts.push(...c);
      working.set(canonicalId, merged);
    } else {
      working.set(canonicalId, { ...legacy, id: canonicalId });
    }
    working.delete(legacyId);
    if (baseById.has(legacyId)) {
      const b = baseById.get(legacyId)!;
      removals.set(legacyId, { id: legacyId, occurredAt: b.occurredAt });
      stats.deduplicated++;
    }
  }

  for (const [id, e] of [...working.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (e.kind !== 'issue.closed.authored') continue;
    if (ambiguousIds.has(id)) {
      equivalence.ambiguous++;
      working.set(id, { ...e, sourceClass: 'unknown' });
      conflicts.push({
        kind: 'unresolved-equivalence',
        id,
        detail: 'ambiguous issue.closed.authored object/timeline correspondence (fail-closed)',
      });
    } else if (e.sourceId.startsWith('account:')) {
      equivalence.unmatchedLegacy++;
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
