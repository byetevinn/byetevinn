import type { MetricId } from '@byetevinn/contracts';

/** Discrete, non-overlapping events that may be added together as "selected events". */
export const GROUPABLE_EVENTS: readonly MetricId[] = [
  'commitsObserved',
  'prsCreated',
  'issuesCreated',
  'reviewsSubmitted',
];

export type GroupMode = 'grouped' | 'separate';

export type GroupBlock =
  | 'single'
  | 'official_mixed'
  | 'overlapping_states'
  | 'mixed_units'
  | 'not_additive'
  | 'unavailable';

export interface GroupEligibility {
  ok: boolean;
  /** Why the grouped mode is unavailable (null when ok). */
  reason: GroupBlock | null;
}

export type MetricUnit =
  | 'contributions'
  | 'commits'
  | 'pull_requests'
  | 'issues'
  | 'reviews'
  | 'lines'
  | 'days'
  | 'percent'
  | 'seconds'
  | 'contributions_per_day'
  | 'commits_per_day'
  | 'prs_per_week';

const OVERLAPPING = new Set<MetricId>([
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'prsMergedByMe',
  'issuesClosedAuthored',
  'issuesClosedByMe',
]);
const LINE_FAMILY = new Set<MetricId>([
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
]);
const RATE_OR_STREAK = new Set<MetricId>([
  'activeDays',
  'currentStreak',
  'longestStreak',
  'mergeRate',
  'medianPrCycleSeconds',
  'medianIssueResolutionSeconds',
  'avgContributionsPerDay',
  'avgCommitsPerActiveDay',
  'avgPrsPerWeek',
]);

/**
 * Grouping adds only compatible discrete events (commits observed, PRs created, issues created,
 * reviews submitted). Official contributions, unique PR/issue outcomes, line counts (raw/adjusted/
 * excluded overlap) and non-additive metrics are never summed with anything.
 */
export function groupEligibility(ids: readonly MetricId[]): GroupEligibility {
  if (ids.length < 2) return { ok: false, reason: 'single' };
  if (ids.includes('officialContributions')) return { ok: false, reason: 'official_mixed' };
  if (ids.some((i) => RATE_OR_STREAK.has(i))) return { ok: false, reason: 'not_additive' };
  if (ids.some((i) => OVERLAPPING.has(i) || LINE_FAMILY.has(i))) {
    return {
      ok: false,
      reason: ids.every((i) => LINE_FAMILY.has(i)) ? 'overlapping_states' : 'mixed_units',
    };
  }
  return ids.every((i) => GROUPABLE_EVENTS.includes(i))
    ? { ok: true, reason: null }
    : { ok: false, reason: 'mixed_units' };
}

export function unitOf(metric: MetricId): MetricUnit {
  switch (metric) {
    case 'officialContributions':
      return 'contributions';
    case 'commitsObserved':
      return 'commits';
    case 'prsCreated':
    case 'prsMergedAuthored':
    case 'prsMergedByMe':
    case 'prsClosedUnmerged':
      return 'pull_requests';
    case 'issuesCreated':
    case 'issuesClosedAuthored':
    case 'issuesClosedByMe':
      return 'issues';
    case 'reviewsSubmitted':
      return 'reviews';
    case 'activeDays':
    case 'currentStreak':
    case 'longestStreak':
      return 'days';
    case 'mergeRate':
      return 'percent';
    case 'medianPrCycleSeconds':
    case 'medianIssueResolutionSeconds':
      return 'seconds';
    case 'avgContributionsPerDay':
      return 'contributions_per_day';
    case 'avgCommitsPerActiveDay':
      return 'commits_per_day';
    case 'avgPrsPerWeek':
      return 'prs_per_week';
    default:
      return 'lines';
  }
}
