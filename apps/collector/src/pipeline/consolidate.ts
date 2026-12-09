import {
  EventSchema,
  planCanonicalConsolidation,
  SOURCE_CLASSES,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
  type NormalizedEvent,
  type SourceResolutionProof,
} from '@byetevinn/collection';
import { canonical, StateError, type CommitResult, type Store } from '@byetevinn/storage';
import { z } from 'zod';

const CONFLICTS_PATH = 'indexes/consolidation-conflicts.json';
const CONFLICT_KINDS = [
  'source-class',
  'source-ref',
  'official-count',
  'occurred-at',
  'unresolved-equivalence',
] as const;
const LOCK_KINDS = new Set<ConsolidationConflict['kind']>([
  'source-class',
  'source-ref',
  'unresolved-equivalence',
]);

const EquivalenceSchema = z
  .object({
    resolved: z.number().int().nonnegative(),
    unmatchedLegacy: z.number().int().nonnegative(),
    ambiguous: z.number().int().nonnegative(),
  })
  .strict();

const ResolutionSchema = z
  .object({
    sourceClass: z.enum(SOURCE_CLASSES).optional(),
    sourceRef: z.string().min(1).optional(),
    reason: z.string().min(1),
    authorized: z.boolean(),
    resolvedAt: z.string().min(1).optional(),
  })
  .strict();

const DurableConflictRecordSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(CONFLICT_KINDS),
    status: z.enum(['open', 'resolved']),
    detail: z.string().min(1),
    evidence: z.record(z.string(), z.unknown()).optional(),
    distinctEvidences: z.array(z.record(z.string(), z.unknown())).optional(),
    resolution: ResolutionSchema.optional(),
    previousResolutions: z.array(ResolutionSchema).optional(),
  })
  .strict()
  .refine(
    (r) => r.status !== 'resolved' || (r.resolution !== undefined && r.resolution.authorized),
    'resolved_requires_authorized_proof',
  );

const DurableConflictsV1Schema = z
  .object({
    version: z.literal(1),
    equivalence: EquivalenceSchema,
    records: z.array(DurableConflictRecordSchema),
  })
  .strict();

const LegacyConflictsSchema = z
  .object({
    equivalence: EquivalenceSchema,
    conflicts: z.array(
      z
        .object({
          kind: z.enum(CONFLICT_KINDS),
          id: z.string().min(1),
          detail: z.string().min(1),
          evidence: z.record(z.string(), z.unknown()).optional(),
        })
        .strict(),
    ),
  })
  .strict();

export type ConflictResolutionRecord = z.infer<typeof ResolutionSchema>;
export type DurableConflictRecord = z.infer<typeof DurableConflictRecordSchema>;
export type DurableConflictsState = z.infer<typeof DurableConflictsV1Schema>;

export interface StoreConsolidationResult {
  plan: ConsolidationPlan['stats'];
  equivalence: EquivalenceSummary;
  conflicts: ConsolidationConflict[];
  durableConflicts: DurableConflictsState;
  commit: CommitResult | null;
}

const recordKey = (id: string, kind: ConsolidationConflict['kind']): string => `${id}::${kind}`;

function evidenceDedupeKey(ev: Record<string, unknown>): string {
  const normSide = (s: unknown): unknown => {
    if (!s || typeof s !== 'object') return s;
    const o = { ...(s as Record<string, unknown>) };
    if (o['sourceClass'] === 'unknown') delete o['sourceClass'];
    return o;
  };
  const base = normSide(ev) as Record<string, unknown>;
  return canonical({
    ...base,
    ...(base['a'] !== undefined && { a: normSide(base['a']) }),
    ...(base['b'] !== undefined && { b: normSide(base['b']) }),
  });
}

function dedupeEvidences(items: readonly Record<string, unknown>[]): Record<string, unknown>[] {
  const byKey = new Map<string, Record<string, unknown>>();
  for (const item of items) {
    const k = evidenceDedupeKey(item);
    if (!byKey.has(k)) byKey.set(k, item);
  }
  return [...byKey.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((e) => e[1]);
}

function dedupeCanonical<T>(items: readonly T[]): T[] {
  const byKey = new Map<string, T>();
  for (const item of items) byKey.set(canonical(item), item);
  return [...byKey.entries()].sort((a, b) => a[0].localeCompare(b[0])).map((e) => e[1]);
}

function parseDurableConflicts(raw: string | null): Map<string, DurableConflictRecord> {
  const map = new Map<string, DurableConflictRecord>();
  if (raw === null) return map;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new StateError('STATE_CORRUPT', 'consolidation-conflicts.json unreadable');
  }
  const v1 = DurableConflictsV1Schema.safeParse(json);
  if (v1.success) {
    for (const r of v1.data.records) map.set(recordKey(r.id, r.kind), r);
    return map;
  }
  const legacy = LegacyConflictsSchema.safeParse(json);
  if (legacy.success) {
    for (const c of legacy.data.conflicts) {
      map.set(recordKey(c.id, c.kind), {
        id: c.id,
        kind: c.kind,
        status: 'open',
        detail: c.detail,
        ...(c.evidence !== undefined && { evidence: c.evidence }),
      });
    }
    return map;
  }
  throw new StateError('STATE_CORRUPT', 'consolidation-conflicts.json invalid');
}

function mergeDurableConflicts(
  existing: Map<string, DurableConflictRecord>,
  plan: ConsolidationPlan,
  opts: ConsolidationOptions,
): DurableConflictsState {
  const next = new Map(existing);
  const reEmitted = new Set<string>();

  for (const c of plan.conflicts) {
    const k = recordKey(c.id, c.kind);
    reEmitted.add(k);
    const prev = next.get(k);
    const detail = prev?.status === 'open' ? prev.detail : c.detail;
    const evidence = prev?.evidence ?? c.evidence;
    const isRepeatLockEvidence =
      prev?.status === 'open' &&
      c.kind === 'unresolved-equivalence' &&
      c.evidence?.['sourceClass'] === 'unknown';
    const allEvidences = dedupeEvidences([
      ...(prev?.distinctEvidences ?? (prev?.evidence ? [prev.evidence] : [])),
      ...(!isRepeatLockEvidence && c.evidence ? [c.evidence] : []),
    ]);
    const prevResolutions = dedupeCanonical([
      ...(prev?.previousResolutions ?? []),
      ...(prev?.resolution ? [prev.resolution] : []),
    ]);
    next.set(k, {
      id: c.id,
      kind: c.kind,
      status: 'open',
      detail,
      ...(evidence !== undefined && { evidence }),
      ...(allEvidences.length > 1 && { distinctEvidences: allEvidences }),
      ...(prevResolutions.length > 0 && { previousResolutions: prevResolutions }),
    });
  }

  for (const [k, rec] of next.entries()) {
    if (rec.status !== 'open' || reEmitted.has(k)) continue;
    let nextResolution: ConflictResolutionRecord | undefined;
    if (rec.kind === 'unresolved-equivalence' && opts.legacyIssueCloseMap?.has(rec.id)) {
      nextResolution = { reason: 'canonical-equivalence-mapped', authorized: true };
    } else {
      const proof: SourceResolutionProof | undefined = opts.resolvedConflicts?.get(rec.id);
      if ((rec.kind === 'source-class' || rec.kind === 'source-ref') && proof?.authorized) {
        nextResolution = {
          sourceClass: proof.sourceClass,
          ...(proof.sourceRef !== undefined && { sourceRef: proof.sourceRef }),
          reason: proof.reason,
          authorized: true,
          ...(proof.resolvedAt !== undefined && { resolvedAt: proof.resolvedAt }),
        };
      }
    }
    if (nextResolution) {
      next.set(k, {
        ...rec,
        status: 'resolved',
        resolution: nextResolution,
      });
    }
  }

  const records = [...next.values()].sort(
    (a, b) => a.id.localeCompare(b.id) || a.kind.localeCompare(b.kind),
  );
  return { version: 1, equivalence: plan.equivalence, records };
}

/**
 * Consolidates `incoming` events into `store` using canonical identity resolution,
 * attribute-level deterministic merging, and transactional durable private conflict recording.
 * Fails closed on corrupt conflict index; returns `commit: null` when idempotent.
 */
export async function consolidateIntoStore(
  store: Store,
  incoming: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): Promise<StoreConsolidationResult> {
  const existingRaw = await store.fs.read(CONFLICTS_PATH);
  const existingRecords = parseDurableConflicts(existingRaw);
  const rawStored = await store.loadEvents();
  const baseEvents = rawStored.map((e) => EventSchema.parse(e));

  const openConflictIds = new Set<string>(opts.openConflictIds ?? []);
  for (const rec of existingRecords.values()) {
    if (rec.status === 'open' && LOCK_KINDS.has(rec.kind)) openConflictIds.add(rec.id);
  }

  const plan = planCanonicalConsolidation(baseEvents, incoming, { ...opts, openConflictIds });
  const durableConflicts = mergeDurableConflicts(existingRecords, plan, opts);
  const nextConflictsJson = canonical(durableConflicts);
  const existingSortedRecords = [...existingRecords.values()].sort(
    (a, b) => a.id.localeCompare(b.id) || a.kind.localeCompare(b.kind),
  );
  const recordsChanged = canonical(existingSortedRecords) !== canonical(durableConflicts.records);
  const conflictsChanged =
    (durableConflicts.records.length > 0 || existingRaw !== null) && recordsChanged;

  if (plan.upserts.length === 0 && plan.removals.length === 0 && !conflictsChanged) {
    return {
      plan: plan.stats,
      equivalence: plan.equivalence,
      conflicts: plan.conflicts,
      durableConflicts,
      commit: null,
    };
  }

  const commit = await store.commit({
    events: plan.upserts,
    remove: plan.removals,
    ...(conflictsChanged && {
      auxFiles: [{ path: CONFLICTS_PATH, data: nextConflictsJson }],
    }),
  });
  return {
    plan: plan.stats,
    equivalence: plan.equivalence,
    conflicts: plan.conflicts,
    durableConflicts,
    commit,
  };
}
