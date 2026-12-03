import { EventSchema, type NormalizedEvent } from '@byetevinn/collection';
import { spDay } from './time.js';

export type EventLike = NormalizedEvent;

export interface Code {
  rawAdded: number;
  rawRemoved: number;
  adjAdded: number;
  adjRemoved: number;
}

/** Everything the engine needs to know about one day; sums of buckets are the higher periods. */
export interface DayBucket {
  official: number;
  commits: number;
  commitsWithCode: number;
  code: Code;
  prsCreated: number;
  prsMergedAuthored: number;
  prsMergedByMe: number;
  prsClosedUnmerged: number;
  issuesCreated: number;
  issuesClosedAuthored: number;
  issuesClosedByMe: number;
  reviews: number;
  /** Merged PRs whose creation falls on this day (denominator-aligned cohort numerator). */
  cohortMerged: number;
  /** Cycle times (s) of PRs merged on this day. */
  cycles: number[];
  /** Any activity event (commit, PR, issue, review or official contribution > 0). */
  active: boolean;
}

export const emptyBucket = (): DayBucket => ({
  official: 0,
  commits: 0,
  commitsWithCode: 0,
  code: { rawAdded: 0, rawRemoved: 0, adjAdded: 0, adjRemoved: 0 },
  prsCreated: 0,
  prsMergedAuthored: 0,
  prsMergedByMe: 0,
  prsClosedUnmerged: 0,
  issuesCreated: 0,
  issuesClosedAuthored: 0,
  issuesClosedByMe: 0,
  reviews: 0,
  cohortMerged: 0,
  cycles: [],
  active: false,
});

/** Days an event contributes to: its own day, plus the creation day of a merged PR (cohort). */
export function daysOf(e: EventLike): string[] {
  const own =
    e.kind === 'contribution.official' ? (e.day ?? spDay(e.occurredAt)) : spDay(e.occurredAt);
  return e.kind === 'pr.merged.authored' && e.createdAt ? [own, spDay(e.createdAt)] : [own];
}

/** Adds one event to the buckets it belongs to (creating them). Pure aside from `into`. */
export function addEvent(into: Map<string, DayBucket>, e: EventLike): void {
  const [own, created] = daysOf(e);
  const bucket = (d: string): DayBucket => {
    let b = into.get(d);
    if (!b) into.set(d, (b = emptyBucket()));
    return b;
  };
  const b = bucket(own!);
  switch (e.kind) {
    case 'contribution.official':
      b.official += e.count ?? 0;
      if ((e.count ?? 0) > 0) b.active = true;
      return;
    case 'commit.authored':
      b.commits++;
      if (e.code) {
        b.commitsWithCode++;
        for (const k of Object.keys(b.code) as Array<keyof Code>) b.code[k] += e.code[k];
      }
      break;
    case 'pr.created':
      b.prsCreated++;
      break;
    case 'pr.merged.authored':
      b.prsMergedAuthored++;
      if (e.cycleSeconds !== undefined) b.cycles.push(e.cycleSeconds);
      if (created !== undefined) bucket(created).cohortMerged++;
      break;
    case 'pr.merged.by-me':
      b.prsMergedByMe++;
      break;
    case 'pr.closed-unmerged.authored':
      b.prsClosedUnmerged++;
      break;
    case 'issue.created':
      b.issuesCreated++;
      break;
    case 'issue.closed.authored':
      b.issuesClosedAuthored++;
      break;
    case 'issue.closed.by-me':
    case 'issue.reopened.by-me':
      if (e.kind === 'issue.closed.by-me') b.issuesClosedByMe++;
      break;
    case 'review.submitted':
      b.reviews++;
      break;
  }
  // Closings by me alone and reopenings are not "activity days" by the methodology's activity set.
  if (
    e.kind !== 'issue.closed.by-me' &&
    e.kind !== 'issue.reopened.by-me' &&
    e.kind !== 'pr.merged.by-me'
  )
    b.active = true;
}

/** Canonical form: arrival order must not leak into a bucket. */
export function finalizeBuckets(state: Map<string, DayBucket>): void {
  for (const b of state.values()) b.cycles.sort((x, y) => x - y);
}

/** Validates events at the boundary: malformed events are rejected, never silently counted. */
export function parseEvents(raw: unknown[]): EventLike[] {
  return raw.map((r) => {
    const parsed = EventSchema.safeParse(r);
    if (!parsed.success) throw new TypeError('invalid event');
    return parsed.data;
  });
}
