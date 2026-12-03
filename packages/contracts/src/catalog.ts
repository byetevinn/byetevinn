/**
 * Single source of truth for publishable metrics. Adding a metric here is a deliberate,
 * reviewed contract change: unknown metrics are rejected everywhere else.
 */
export type MetricKind = 'count' | 'signed' | 'decimal' | 'percent' | 'duration';

export const METRICS = {
  officialContributions: 'count',
  commitsObserved: 'count',
  prsCreated: 'count',
  prsMergedAuthored: 'count',
  prsMergedByMe: 'count',
  prsClosedUnmerged: 'count',
  issuesCreated: 'count',
  issuesClosedAuthored: 'count',
  issuesClosedByMe: 'count',
  reviewsSubmitted: 'count',
  linesAdded: 'count',
  linesRemoved: 'count',
  linesModified: 'count',
  netGrowth: 'signed',
  rawVolume: 'count',
  adjustedVolume: 'count',
  excludedVolume: 'count',
  activeDays: 'count',
  currentStreak: 'count',
  longestStreak: 'count',
  avgContributionsPerDay: 'decimal',
  avgCommitsPerActiveDay: 'decimal',
  avgPrsPerWeek: 'decimal',
  mergeRate: 'percent',
  medianPrCycleSeconds: 'duration',
} as const satisfies Record<string, MetricKind>;

export type MetricId = keyof typeof METRICS;
export const METRIC_IDS = Object.keys(METRICS) as [MetricId, ...MetricId[]];

/** Metrics for which personal records (best day/month/year/history) may be published. */
export const RECORDABLE = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'reviewsSubmitted',
  'issuesCreated',
  'longestStreak',
] as const satisfies readonly MetricId[];
export type RecordableId = (typeof RECORDABLE)[number];

/**
 * Exact arithmetic relations: publishing any two members reveals the third, so suppression of
 * one member must propagate to all (complementary suppression).
 */
export const RELATIONS: ReadonlyArray<readonly MetricId[]> = [
  ['linesModified', 'linesAdded', 'linesRemoved'],
  ['netGrowth', 'linesAdded', 'linesRemoved'],
];

/** Closed allowlist of languages that may appear publicly (avoids leaking niche stacks). */
export const LANGUAGES = [
  'TypeScript',
  'JavaScript',
  'Python',
  'HTML',
  'CSS',
  'Shell',
  'SQL',
  'Dockerfile',
  'Markdown',
  'JSON',
  'YAML',
] as const;
export type LanguageId = (typeof LANGUAGES)[number];

export const SOURCES = ['official', 'commits', 'prs', 'issues', 'reviews', 'languages'] as const;
export type SourceId = (typeof SOURCES)[number];

export function isValidValue(kind: MetricKind, v: number): boolean {
  if (!Number.isFinite(v)) return false;
  switch (kind) {
    case 'count':
      return Number.isInteger(v) && v >= 0;
    case 'signed':
      return Number.isInteger(v);
    case 'decimal':
    case 'duration':
      return v >= 0;
    case 'percent':
      return v >= 0 && v <= 100;
  }
}
