import {
  EventSchema,
  planCanonicalConsolidation,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
  type NormalizedEvent,
  type SourceResolutionProof,
} from '@byetevinn/collection';
import { canonical, type CommitResult, type Store } from '@byetevinn/storage';

const CONFLICTS_PATH = 'indexes/consolidation-conflicts.json';
const LOCK_KINDS = new Set<ConsolidationConflict['kind']>([
  'source-class',
  'source-ref',
  'unresolved-equivalence',
]);

export interface DurableConflictRecord {
  id: string;
  kind: ConsolidationConflict['kind'];
  status: 'open' | 'resolved';
  detail: string;
  evidence?: Record<string, unknown>;
  resolution?: {
    sourceClass?: NormalizedEvent['sourceClass'];
    sourceRef?: string;
    reason: string;
    authorized: boolean;
    resolvedAt?: string;
  };
}

export interface DurableConflictsState {
  version: 1;
  equivalence: EquivalenceSummary;
  records: DurableConflictRecord[];
}

export interface StoreConsolidationResult {
  plan: ConsolidationPlan['stats'];
  equivalence: EquivalenceSummary;
  conflicts: ConsolidationConflict[];
  durableConflicts: DurableConflictsState;
  commit: CommitResult | null;
}

const recordKey = (id: string, kind: ConsolidationConflict['kind']): string => `${id}::${kind}`;

function parseDurableConflicts(raw: string | null): Map<string, DurableConflictRecord> {
  const map = new Map<string, DurableConflictRecord>();
  if (!raw) return map;
  try {
    const parsed = JSON.parse(raw) as {
      records?: DurableConflictRecord[];
      conflicts?: ConsolidationConflict[];
    };
    if (Array.isArray(parsed.records)) {
      for (const r of parsed.records) map.set(recordKey(r.id, r.kind), r);
    } else if (Array.isArray(parsed.conflicts)) {
      for (const c of parsed.conflicts) {
        map.set(recordKey(c.id, c.kind), { ...c, status: 'open' });
      }
    }
  } catch {
    /* corrupt index is rebuilt from current run */
  }
  return map;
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
    next.set(k, {
      id: c.id,
      kind: c.kind,
      status: 'open',
      detail,
      ...(evidence !== undefined && { evidence }),
    });
  }

  for (const [k, rec] of next.entries()) {
    if (rec.status !== 'open' || reEmitted.has(k)) continue;
    if (rec.kind === 'unresolved-equivalence' && opts.legacyIssueCloseMap?.has(rec.id)) {
      next.set(k, {
        ...rec,
        status: 'resolved',
        resolution: { reason: 'canonical-equivalence-mapped', authorized: true },
      });
      continue;
    }
    const proof: SourceResolutionProof | undefined = opts.resolvedConflicts?.get(rec.id);
    if ((rec.kind === 'source-class' || rec.kind === 'source-ref') && proof?.authorized === true) {
      next.set(k, {
        ...rec,
        status: 'resolved',
        resolution: {
          sourceClass: proof.sourceClass,
          ...(proof.sourceRef !== undefined && { sourceRef: proof.sourceRef }),
          reason: proof.reason,
          authorized: true,
          ...(proof.resolvedAt !== undefined && { resolvedAt: proof.resolvedAt }),
        },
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
 * Returns `commit: null` when nothing changed (zero-increment idempotency).
 */
export async function consolidateIntoStore(
  store: Store,
  incoming: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): Promise<StoreConsolidationResult> {
  const rawStored = await store.loadEvents();
  const baseEvents = rawStored.map((e) => EventSchema.parse(e));
  const existingRaw = await store.fs.read(CONFLICTS_PATH);
  const existingRecords = parseDurableConflicts(existingRaw);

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
