import { canonical } from './canon-helper.js';
import type { NormalizedEvent } from './events.js';

export interface ConsolidationConflict {
  kind: 'source-class' | 'source-ref' | 'official-count' | 'unresolved-equivalence';
  id: string;
  detail: string;
}

export interface ConsolidationPlan {
  upserts: NormalizedEvent[];
  removals: Array<{ id: string; occurredAt: string }>;
  conflicts: ConsolidationConflict[];
  stats: {
    identical: number;
    enriched: number;
    updated: number;
    inserted: number;
    deduplicated: number;
    partitionMoved: number;
  };
}

export interface ConsolidationOptions {
  /** Maps legacy `issue.closed.authored` object-based event IDs to canonical timeline event IDs. */
  legacyIssueCloseMap?: ReadonlyMap<string, string>;
  /** When true (default), `official-public:*` supersedes `official:*` on overlapping days. */
  preferPublicOfficial?: boolean;
}

const SHA_TAIL = /([0-9a-f]{40})$/i;

function codeRank(c: NormalizedEvent['code'] | undefined): number {
  if (!c) return 0;
  if (c.filterVersion === 'cf2') return 3;
  if (c.filterVersion === 'cf1') return 2;
  return 1;
}

function pickCode(a: NormalizedEvent, b: NormalizedEvent): NormalizedEvent['code'] | undefined {
  const ra = codeRank(a.code);
  const rb = codeRank(b.code);
  if (ra !== rb) return rb > ra ? b.code : a.code;
  if (!a.code) return undefined;
  return b.updatedAt > a.updatedAt ? b.code : a.code;
}

function pickSourceClass(
  a: NormalizedEvent,
  b: NormalizedEvent,
  conflicts: ConsolidationConflict[],
): NormalizedEvent['sourceClass'] | undefined {
  const ca = a.sourceClass;
  const cb = b.sourceClass;
  if (!ca) return cb;
  if (!cb || ca === cb) return ca;
  if (ca === 'unknown') return cb;
  if (cb === 'unknown') return ca;
  // Revocation: third-party-public -> third-party always wins (fail-closed).
  if (ca === 'third-party-public' && cb === 'third-party') return 'third-party';
  if (cb === 'third-party-public' && ca === 'third-party') return 'third-party';
  conflicts.push({
    kind: 'source-class',
    id: a.id,
    detail: `${ca} vs ${cb}`,
  });
  return b.updatedAt > a.updatedAt ? cb : ca;
}

/**
 * Deterministic attribute-level merge for two observations of the same logical event.
 * Richer attributes (`code` cf2 > cf1, `sourceClass`, `sourceRef`, `mergedAt`, `cycleSeconds`)
 * are preserved even when a newer observation omits them.
 */
export function mergeEventAttributes(
  existing: NormalizedEvent,
  incoming: NormalizedEvent,
): { merged: NormalizedEvent; conflicts: ConsolidationConflict[] } {
  const conflicts: ConsolidationConflict[] = [];
  const newer = incoming.updatedAt > existing.updatedAt ? incoming : existing;
  const older = newer === incoming ? existing : incoming;

  const code = pickCode(existing, incoming);
  const sourceClass = pickSourceClass(existing, incoming, conflicts);
  const sourceRef = newer.sourceRef ?? older.sourceRef;
  if (newer.sourceRef && older.sourceRef && newer.sourceRef !== older.sourceRef) {
    conflicts.push({ kind: 'source-ref', id: existing.id, detail: 'sourceRef mismatch' });
  }
  const mergedAt = newer.mergedAt ?? older.mergedAt;
  const cycleSeconds = newer.cycleSeconds ?? older.cycleSeconds;
  const day = newer.day ?? older.day;
  const count = newer.count ?? older.count;
  if (
    existing.kind === 'contribution.official' &&
    existing.updatedAt === incoming.updatedAt &&
    existing.count !== incoming.count
  ) {
    conflicts.push({
      kind: 'official-count',
      id: existing.id,
      detail: `${existing.count ?? 0} vs ${incoming.count ?? 0}`,
    });
  }

  const merged: NormalizedEvent = {
    ...older,
    ...newer,
    id: existing.id,
    kind: existing.kind,
    sourceId: existing.sourceId,
    occurredAt: newer.occurredAt,
    updatedAt: newer.updatedAt,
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

function commitShaOf(e: NormalizedEvent): string | null {
  if (e.kind !== 'commit.authored') return null;
  const m = SHA_TAIL.exec(e.id);
  return m ? m[1]!.toLowerCase() : null;
}

/**
 * Plans an idempotent, deterministic consolidation of `incomingEvents` onto `baseEvents`.
 * Resolves attribute-level enrichment, partition moves, `official` vs `official-public`
 * overlap, legacy `issue.closed.authored` object->timeline equivalence, and cross-source SHA dedupe.
 */
export function planCanonicalConsolidation(
  baseEvents: readonly NormalizedEvent[],
  incomingEvents: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): ConsolidationPlan {
  const preferPublicOfficial = opts.preferPublicOfficial ?? true;
  const legacyMap = opts.legacyIssueCloseMap ?? new Map<string, string>();
  const conflicts: ConsolidationConflict[] = [];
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

  const sortedIncoming = [...incomingEvents].sort((a, b) => a.id.localeCompare(b.id));
  for (const raw of sortedIncoming) {
    const targetId =
      raw.kind === 'issue.closed.authored' && legacyMap.has(raw.id)
        ? legacyMap.get(raw.id)!
        : raw.id;
    const candidate: NormalizedEvent = targetId === raw.id ? raw : { ...raw, id: targetId };

    if (targetId !== raw.id && baseById.has(raw.id)) {
      const legacy = baseById.get(raw.id)!;
      removals.set(legacy.id, { id: legacy.id, occurredAt: legacy.occurredAt });
      working.delete(raw.id);
      stats.deduplicated++;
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

  // Reconcile any legacy issue.closed.authored still in base when mapped to a timeline ID.
  for (const [legacyId, canonicalId] of legacyMap) {
    const legacy = working.get(legacyId);
    if (!legacy) continue;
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

  // Deduplicate official vs official-public on overlapping days (prefer official-public).
  if (preferPublicOfficial) {
    const publicDays = new Set<string>();
    for (const e of working.values()) {
      if (e.kind === 'contribution.official' && e.sourceId.startsWith('official-public:')) {
        publicDays.add(e.day ?? e.occurredAt.slice(0, 10));
      }
    }
    for (const [id, e] of [...working.entries()]) {
      if (
        e.kind === 'contribution.official' &&
        e.sourceId.startsWith('official:') &&
        publicDays.has(e.day ?? e.occurredAt.slice(0, 10))
      ) {
        working.delete(id);
        if (baseById.has(id)) {
          const b = baseById.get(id)!;
          removals.set(id, { id, occurredAt: b.occurredAt });
        }
        stats.deduplicated++;
      }
    }
  }

  // Deduplicate commit.authored by trailing 40-char SHA across different sourceIds (prefer repo:*).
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
    conflicts,
    stats,
  };
}
