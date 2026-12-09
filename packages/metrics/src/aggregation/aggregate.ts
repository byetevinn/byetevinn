import {
  addEvent,
  daysOf,
  emptyBucket,
  finalizeBuckets,
  type AggregateOptions,
  type DayBucket,
  type EventLike,
} from './buckets.js';

export type DayState = Map<string, DayBucket>;

/** Full recomputation from the complete event set (the reference semantics). */
export function fullAggregate(events: readonly EventLike[], opts?: AggregateOptions): DayState {
  const state: DayState = new Map();
  for (const e of events) addEvent(state, e, opts);
  finalizeBuckets(state);
  return state;
}

/** Days whose buckets may differ between two versions of the event set (added, changed, removed). */
export function affectedDays(
  before: readonly EventLike[],
  after: readonly EventLike[],
): Set<string> {
  const prev = new Map(before.map((e) => [e.id, e]));
  const days = new Set<string>();
  const mark = (e: EventLike): void => daysOf(e).forEach((d) => days.add(d));
  for (const e of after) {
    const old = prev.get(e.id);
    if (!old || JSON.stringify(old) !== JSON.stringify(e)) {
      mark(e);
      if (old) mark(old);
    }
    prev.delete(e.id);
  }
  for (const gone of prev.values()) mark(gone);
  return days;
}

/**
 * Incremental update: only the affected day buckets are rebuilt, from the events that touch them.
 * `eventsTouching` must return every event contributing to any of the given days. Higher periods
 * are derived from day buckets, so nothing else needs recomputation. Returns the days rebuilt.
 */
export function incrementalAggregate(
  state: DayState,
  days: ReadonlySet<string>,
  eventsTouching: (days: ReadonlySet<string>) => Iterable<EventLike>,
  opts?: AggregateOptions,
): DayState {
  const next: DayState = new Map(state);
  for (const d of days) next.delete(d);
  const rebuilt: DayState = new Map();
  for (const e of eventsTouching(days)) addEvent(rebuilt, e, opts);
  finalizeBuckets(rebuilt);
  for (const d of days) {
    const b = rebuilt.get(d);
    if (b) next.set(d, b);
  }
  return next;
}

export { emptyBucket };
