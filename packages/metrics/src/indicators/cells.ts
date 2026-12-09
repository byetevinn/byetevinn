import type { MetricId, MetricValue, SourceId } from '@byetevinn/contracts';
import type { DayBucket } from '../aggregation/buckets.js';
import { ACTIVITY_SOURCES, combined, type Coverage, type Level } from '../aggregation/coverage.js';
import { currentStreak, runsIn } from './streaks.js';
import { daysBetween } from '../periods/time.js';

/** Minimum cohort for a published merge rate (smaller cohorts are too noisy). */
export const MIN_COHORT = 5;

export interface Ctx {
  today: string;
  coverage: readonly Coverage[];
  days: ReadonlyMap<string, DayBucket>;
  /** Sorted day keys with activity. */
  activeSorted: readonly string[];
  activeSet: ReadonlySet<string>;
  /** Sorted day keys of all buckets (range queries). */
  keys: readonly string[];
}

export function makeCtx(
  days: ReadonlyMap<string, DayBucket>,
  coverage: readonly Coverage[],
  today: string,
): Ctx {
  const keys = [...days.keys()].sort();
  const activeSorted = keys.filter((k) => days.get(k)!.active);
  return { today, coverage, days, activeSorted, activeSet: new Set(activeSorted), keys };
}

const SOURCE_OF: Record<MetricId, readonly SourceId[]> = {
  officialContributions: ['official'],
  commitsObserved: ['commits'],
  prsCreated: ['prs'],
  prsMergedAuthored: ['prs'],
  prsMergedByMe: ['prs'],
  prsClosedUnmerged: ['prs'],
  issuesCreated: ['issues'],
  issuesClosedAuthored: ['issues'],
  issuesClosedByMe: ['issues'],
  reviewsSubmitted: ['reviews'],
  linesAdded: ['commits'],
  linesRemoved: ['commits'],
  linesModified: ['commits'],
  netGrowth: ['commits'],
  rawVolume: ['commits'],
  adjustedVolume: ['commits'],
  excludedVolume: ['commits'],
  activeDays: ACTIVITY_SOURCES,
  currentStreak: ACTIVITY_SOURCES,
  longestStreak: ACTIVITY_SOURCES,
  avgContributionsPerDay: ['official'],
  avgCommitsPerActiveDay: ACTIVITY_SOURCES,
  avgPrsPerWeek: ['prs'],
  mergeRate: ['prs'],
  medianPrCycleSeconds: ['prs'],
  medianIssueResolutionSeconds: ['issues'],
};
export const sourcesOf = (id: MetricId): readonly SourceId[] => SOURCE_OF[id];

interface Agg {
  b: DayBucket;
  activeDays: number;
  commitsAll: boolean;
  cycles: number[];
  issueCycles: number[];
}

export function sumRange(ctx: Ctx, start: string, end: string): Agg {
  const b = emptySum();
  let commitsAll = true;
  const cycles: number[] = [];
  const issueCycles: number[] = [];
  let lo = 0;
  let hi = ctx.keys.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ctx.keys[mid]! < start) lo = mid + 1;
    else hi = mid;
  }
  let activeDays = 0;
  for (let i = lo; i < ctx.keys.length && ctx.keys[i]! <= end; i++) {
    const d = ctx.days.get(ctx.keys[i]!)!;
    for (const k of Object.keys(b.code) as Array<keyof DayBucket['code']>) b.code[k] += d.code[k];
    for (const k of NUMERIC) (b[k] as number) += d[k] as number;
    if (d.active) activeDays++;
    if (d.commits - (d.commitsCodeExcluded ?? 0) !== d.commitsWithCode) commitsAll = false;
    cycles.push(...d.cycles);
    issueCycles.push(...d.issueCycles);
  }
  return { b, activeDays, commitsAll, cycles, issueCycles };
}

const NUMERIC = [
  'official',
  'commits',
  'commitsWithCode',
  'commitsCodeExcluded',
  'prsCreated',
  'prsMergedAuthored',
  'prsMergedByMe',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'issuesClosedByMe',
  'reviews',
  'cohortMerged',
] as const;

function emptySum(): DayBucket {
  return {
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
  };
}

const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;

function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
}

/** Numeric value of a metric over [start, end]; null means "not computable" (never zero). */
export function rawValue(
  id: MetricId,
  ctx: Ctx,
  start: string,
  end: string,
  agg: Agg,
): number | null {
  const { b } = agg;
  const effEnd = end > ctx.today ? ctx.today : end;
  const elapsed = start > effEnd ? 0 : daysBetween(start, effEnd);
  switch (id) {
    case 'officialContributions':
      return b.official;
    case 'commitsObserved':
      return b.commits;
    case 'prsCreated':
      return b.prsCreated;
    case 'prsMergedAuthored':
      return b.prsMergedAuthored;
    case 'prsMergedByMe':
      return b.prsMergedByMe;
    case 'prsClosedUnmerged':
      return b.prsClosedUnmerged;
    case 'issuesCreated':
      return b.issuesCreated;
    case 'issuesClosedAuthored':
      return b.issuesClosedAuthored;
    case 'issuesClosedByMe':
      return b.issuesClosedByMe;
    case 'reviewsSubmitted':
      return b.reviews;
    case 'linesAdded':
      return b.code.adjAdded;
    case 'linesRemoved':
      return b.code.adjRemoved;
    case 'linesModified':
      return b.code.adjAdded + b.code.adjRemoved;
    case 'netGrowth':
      return b.code.adjAdded - b.code.adjRemoved;
    case 'rawVolume':
      return b.code.rawAdded + b.code.rawRemoved;
    case 'adjustedVolume':
      return b.code.adjAdded + b.code.adjRemoved;
    case 'excludedVolume':
      return b.code.rawAdded + b.code.rawRemoved - (b.code.adjAdded + b.code.adjRemoved);
    case 'activeDays':
      return agg.activeDays;
    case 'currentStreak':
      return currentStreak(ctx.activeSet, effEnd, ctx.today, start);
    case 'longestStreak':
      return Math.max(0, ...runsIn(ctx.activeSorted, start, effEnd).map((r) => r.length));
    case 'avgContributionsPerDay':
      return elapsed > 0 ? round(b.official / elapsed, 2) : null;
    case 'avgCommitsPerActiveDay':
      return agg.activeDays > 0 ? round(b.commits / agg.activeDays, 2) : null;
    case 'avgPrsPerWeek':
      return elapsed > 0 ? round(b.prsCreated / (elapsed / 7), 2) : null;
    case 'mergeRate':
      return b.prsCreated >= MIN_COHORT && b.cohortMerged <= b.prsCreated
        ? round((100 * b.cohortMerged) / b.prsCreated, 1)
        : null;
    case 'medianPrCycleSeconds':
      return median(agg.cycles);
    case 'medianIssueResolutionSeconds':
      return median(agg.issueCycles);
  }
}

export const CODE_METRICS: ReadonlySet<MetricId> = new Set<MetricId>([
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
]);

/**
 * Status semantics: unknown coverage is `unavailable` (never zero); partial coverage gives a lower
 * bound as `incomplete`; open periods are `partial`; zero is only "zero" when observed in full coverage.
 */
export function toValue(
  id: MetricId,
  value: number | null,
  level: Level,
  open: boolean,
  agg: Agg,
): MetricValue {
  if (level === 'none') return { status: 'unavailable', value: null };
  const ratio =
    id.startsWith('avg') ||
    id === 'mergeRate' ||
    id === 'medianPrCycleSeconds' ||
    id === 'medianIssueResolutionSeconds';
  const codeGap = CODE_METRICS.has(id) && !agg.commitsAll;
  if (level === 'partial' || codeGap) return { status: 'incomplete', value: ratio ? null : value };
  if (value === null) return { status: 'unavailable', value: null };
  if (open) return { status: 'partial', value };
  return value === 0 ? { status: 'zero', value: 0 } : { status: 'observed', value };
}

export function metricValue(
  id: MetricId,
  ctx: Ctx,
  start: string,
  end: string,
  open: boolean,
  agg: Agg,
): MetricValue {
  const effEnd = end > ctx.today ? ctx.today : end;
  const level = start > ctx.today ? 'none' : combined(ctx.coverage, sourcesOf(id), start, effEnd);
  return toValue(id, rawValue(id, ctx, start, end, agg), level, open, agg);
}
