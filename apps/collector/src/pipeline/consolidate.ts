import {
  EventSchema,
  planCanonicalConsolidation,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type EquivalenceSummary,
  type NormalizedEvent,
} from '@byetevinn/collection';
import { canonical, type CommitResult, type Store } from '@byetevinn/storage';

const CONFLICTS_PATH = 'indexes/consolidation-conflicts.json';

export interface StoreConsolidationResult {
  plan: ConsolidationPlan['stats'];
  equivalence: EquivalenceSummary;
  conflicts: ConsolidationConflict[];
  commit: CommitResult | null;
}

/**
 * Consolidates `incoming` events into `store` using canonical identity resolution,
 * attribute-level deterministic merging, and durable private conflict recording.
 * Returns `commit: null` when nothing changed (zero-increment idempotency).
 */
export async function consolidateIntoStore(
  store: Store,
  incoming: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): Promise<StoreConsolidationResult> {
  const rawStored = await store.loadEvents();
  const baseEvents = rawStored.map((e) => EventSchema.parse(e));
  const plan = planCanonicalConsolidation(baseEvents, incoming, opts);

  const conflictPayload = canonical({
    equivalence: plan.equivalence,
    conflicts: plan.conflicts,
  });
  const existingConflicts = await store.fs.read(CONFLICTS_PATH);
  if (plan.conflicts.length > 0 && existingConflicts !== conflictPayload) {
    await store.fs.writeAtomic(CONFLICTS_PATH, conflictPayload);
  }

  if (plan.upserts.length === 0 && plan.removals.length === 0) {
    return {
      plan: plan.stats,
      equivalence: plan.equivalence,
      conflicts: plan.conflicts,
      commit: null,
    };
  }
  const commit = await store.commit({
    events: plan.upserts,
    remove: plan.removals,
  });
  return {
    plan: plan.stats,
    equivalence: plan.equivalence,
    conflicts: plan.conflicts,
    commit,
  };
}
