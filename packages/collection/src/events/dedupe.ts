import type { NormalizedEvent } from './events.js';

/** Idempotent merge: same id keeps the version with the newest `updatedAt`. */
export function mergeEvents(
  existing: NormalizedEvent[],
  incoming: NormalizedEvent[],
): NormalizedEvent[] {
  const byId = new Map(existing.map((e) => [e.id, e]));
  for (const e of incoming) {
    const prev = byId.get(e.id);
    if (!prev || prev.updatedAt <= e.updatedAt) byId.set(e.id, e);
  }
  return [...byId.values()].sort(
    (a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id),
  );
}
