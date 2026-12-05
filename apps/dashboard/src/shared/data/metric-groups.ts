import type { MetricId } from '@byetevinn/contracts';

export type GroupMode = 'grouped' | 'separate';

/** Scale family: series of one panel share a Y axis; panels never mix incompatible scales. */
export type PanelId =
  | 'counts'
  | 'lines'
  | 'activity'
  | 'pull_requests'
  | 'issues'
  | 'lines_changes'
  | 'lines_volume'
  | `unit:${string}`;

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

const PANELS: Partial<Record<MetricId, PanelId>> = {
  officialContributions: 'activity',
  commitsObserved: 'activity',
  reviewsSubmitted: 'activity',
  prsCreated: 'pull_requests',
  prsMergedAuthored: 'pull_requests',
  prsMergedByMe: 'pull_requests',
  prsClosedUnmerged: 'pull_requests',
  issuesCreated: 'issues',
  issuesClosedAuthored: 'issues',
  issuesClosedByMe: 'issues',
  linesAdded: 'lines_changes',
  linesRemoved: 'lines_changes',
  linesModified: 'lines_changes',
  netGrowth: 'lines_changes',
  rawVolume: 'lines_volume',
  adjustedVolume: 'lines_volume',
  excludedVolume: 'lines_volume',
};

/**
 * Visual grouping only (never arithmetic): which metrics may share a chart and a Y axis. Counts of
 * activity (official contributions, commits, reviews) share a count scale WITHOUT being added;
 * every other unit keeps its own panel so magnitudes are not flattened against each other.
 */
export function panelOf(metric: MetricId): PanelId {
  return PANELS[metric] ?? `unit:${unitOf(metric)}`;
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

/** Coarse family: counts of work (activity, PRs, issues) or lines of code; anything else is its own unit. */
const coarseOf = (metric: MetricId): PanelId => {
  const fine = panelOf(metric);
  if (fine === 'activity' || fine === 'pull_requests' || fine === 'issues') return 'counts';
  if (fine === 'lines_changes' || fine === 'lines_volume') return 'lines';
  return fine;
};

/** Above this many series a coarse family is split into its finer scale families to stay legible. */
export const MAX_SERIES_PER_CHART = 6;

export interface LayoutGroup<T> {
  key: string;
  panel: PanelId;
  items: T[];
}

/**
 * Chart layout for a selection. Separate: one chart per metric. Grouped: individual series of one
 * scale family drawn together (first-appearance order); a family with too many series is split into
 * finer families so nothing is flattened or unreadable. No values are combined in either mode.
 */
export function layoutGroups<T extends { id: MetricId }>(
  items: readonly T[],
  mode: GroupMode,
): LayoutGroup<T>[] {
  const place = (list: readonly T[], panelFor: (id: MetricId) => PanelId): LayoutGroup<T>[] => {
    const out: LayoutGroup<T>[] = [];
    for (const it of list) {
      const panel = mode === 'separate' ? panelOf(it.id) : panelFor(it.id);
      const key = mode === 'separate' ? it.id : panel;
      const g = out.find((x) => x.key === key);
      if (g) g.items.push(it);
      else out.push({ key, panel, items: [it] });
    }
    return out;
  };
  if (mode === 'separate') return place(items, panelOf);
  return place(items, coarseOf).flatMap((g) =>
    g.items.length > MAX_SERIES_PER_CHART ? place(g.items, panelOf) : [g],
  );
}
