import { EventSchema, type NormalizedEvent } from '@byetevinn/collection';
import { spDay } from '../periods/time.js';

export type EventLike = NormalizedEvent;

export interface Code {
  rawAdded: number;
  rawRemoved: number;
  adjAdded: number;
  adjRemoved: number;
}

export interface AggregateOptions {
  codeFilterVersion?: string;
  codeFilterRevision?: string;
  methodologyVersion?: string;
  excludedMergeShas?: ReadonlySet<string>;
}

/** Everything the engine needs to know about one day; sums of buckets are the higher periods. */
export interface DayBucket {
  official: number;
  commits: number;
  commitsWithCode: number;
  /** Commits whose code volume is intentionally excluded (e.g. multi-parent merges) per RN05. */
  commitsCodeExcluded?: number;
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
  /** Resolution times (s) of authored issues closed on this day. */
  issueCycles: number[];
  /** Adjusted changed lines per language, and of files without a determinable language. */
  langLines: Record<string, number>;
  unclassifiedLines: number;
  /** Any activity event (commit, PR, issue, review or official contribution > 0). */
  active: boolean;
}

export const emptyBucket = (): DayBucket => ({
  official: 0,
  commits: 0,
  commitsWithCode: 0,
  commitsCodeExcluded: 0,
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
  issueCycles: [],
  langLines: {},
  unclassifiedLines: 0,
  active: false,
});

/** The single day an event contributes to (the merge cohort lives on the creation day's event). */
export function daysOf(e: EventLike): string[] {
  return [
    e.kind === 'contribution.official' ? (e.day ?? spDay(e.occurredAt)) : spDay(e.occurredAt),
  ];
}

function commitShaOf(id: string): string | null {
  const sha = id.split(':').pop() ?? '';
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

function isAcceptableCode(c: NonNullable<EventLike['code']>, opts?: AggregateOptions): boolean {
  if (c.adjAdded > c.rawAdded || c.adjRemoved > c.rawRemoved) return false;
  if (c.filterVersion !== undefined && c.filterVersion !== 'cf2') return false;
  if (opts?.codeFilterVersion !== undefined && c.filterVersion !== opts.codeFilterVersion)
    return false;
  if (opts?.codeFilterRevision !== undefined && c.filterRevision !== opts.codeFilterRevision)
    return false;
  if (opts?.methodologyVersion !== undefined && c.methodologyVersion !== opts.methodologyVersion)
    return false;
  if (
    (opts?.codeFilterVersion !== undefined || opts?.codeFilterRevision !== undefined) &&
    (c.languages !== undefined || c.unclassifiedLines !== undefined)
  ) {
    const langSum = Object.values(c.languages ?? {}).reduce((sum, n) => sum + n, 0);
    if (c.adjAdded + c.adjRemoved !== langSum + (c.unclassifiedLines ?? 0)) return false;
  }
  return true;
}

/** Adds one event to the buckets it belongs to (creating them). Pure aside from `into`. */
export function addEvent(
  into: Map<string, DayBucket>,
  e: EventLike,
  opts?: AggregateOptions,
): void {
  const [own] = daysOf(e);
  let b = into.get(own!);
  if (!b) into.set(own!, (b = emptyBucket()));
  switch (e.kind) {
    case 'contribution.official':
      b.official += e.count ?? 0;
      if ((e.count ?? 0) > 0) b.active = true;
      return;
    case 'commit.authored': {
      b.commits++;
      const sha = commitShaOf(e.id);
      if (sha && opts?.excludedMergeShas?.has(sha)) {
        b.commitsCodeExcluded = (b.commitsCodeExcluded ?? 0) + 1;
      } else if (e.code && isAcceptableCode(e.code, opts)) {
        b.commitsWithCode++;
        for (const [lang, n] of Object.entries(e.code.languages ?? {}))
          b.langLines[lang] = (b.langLines[lang] ?? 0) + n;
        b.unclassifiedLines += e.code.unclassifiedLines ?? 0;
        for (const k of Object.keys(b.code) as Array<keyof Code>) b.code[k] += e.code[k];
      }
      break;
    }
    case 'pr.created':
      b.prsCreated++;
      if (e.mergedAt) b.cohortMerged++;
      break;
    case 'pr.merged.authored':
      b.prsMergedAuthored++;
      if (e.cycleSeconds !== undefined) b.cycles.push(e.cycleSeconds);
      break;
    case 'pr.merged.by-me':
      b.prsMergedByMe++;
      break;
    case 'pr.closed-unmerged.authored':
      b.prsClosedUnmerged++;
      break;
    case 'pr.reopened.by-me':
      break;
    case 'issue.created':
      b.issuesCreated++;
      break;
    case 'issue.closed.authored':
      b.issuesClosedAuthored++;
      if (e.cycleSeconds !== undefined) b.issueCycles.push(e.cycleSeconds);
      break;
    case 'issue.closed.by-me':
    case 'issue.reopened.by-me':
      if (e.kind === 'issue.closed.by-me') b.issuesClosedByMe++;
      break;
    case 'review.submitted':
      b.reviews++;
      break;
  }
  b.active = true;
}

/** Canonical form: arrival order must not leak into a bucket. */
export function finalizeBuckets(state: Map<string, DayBucket>): void {
  for (const b of state.values()) {
    b.cycles.sort((x, y) => x - y);
    b.issueCycles.sort((x, y) => x - y);
  }
}

/** Validates events at the boundary: malformed events are rejected, never silently counted. */
export function parseEvents(raw: unknown[]): EventLike[] {
  return raw.map((r) => {
    const parsed = EventSchema.safeParse(r);
    if (!parsed.success) throw new TypeError('invalid event');
    return parsed.data;
  });
}
