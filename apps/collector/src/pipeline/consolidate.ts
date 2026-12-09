import {
  EventSchema,
  planCanonicalConsolidation,
  type ConsolidationConflict,
  type ConsolidationOptions,
  type ConsolidationPlan,
  type NormalizedEvent,
} from '@byetevinn/collection';
import type { CommitResult, Store } from '@byetevinn/storage';

export interface StoreConsolidationResult {
  plan: ConsolidationPlan['stats'];
  conflicts: ConsolidationConflict[];
  commit: CommitResult | null;
}

/**
 * Consolidates `incoming` events into `store` using canonical identity resolution and
 * attribute-level deterministic merging. Returns `commit: null` when nothing changed
 * (zero-increment idempotency).
 */
export async function consolidateIntoStore(
  store: Store,
  incoming: readonly NormalizedEvent[],
  opts: ConsolidationOptions = {},
): Promise<StoreConsolidationResult> {
  const rawStored = await store.loadEvents();
  const baseEvents = rawStored.map((e) => EventSchema.parse(e));
  const plan = planCanonicalConsolidation(baseEvents, incoming, opts);
  if (plan.upserts.length === 0 && plan.removals.length === 0) {
    return { plan: plan.stats, conflicts: plan.conflicts, commit: null };
  }
  const commit = await store.commit({
    events: plan.upserts,
    remove: plan.removals,
  });
  return { plan: plan.stats, conflicts: plan.conflicts, commit };
}
