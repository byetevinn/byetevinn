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
  medianIssueResolutionSeconds: 'duration',
} as const satisfies Record<string, MetricKind>;

export type MetricId = keyof typeof METRICS;
export const METRIC_IDS = Object.keys(METRICS) as [MetricId, ...MetricId[]];

/**
 * Metrics for which records may be published. Derived rates, averages and medians are excluded
 * on purpose; `excludedVolume` is excluded because it is the difference of two recordable metrics.
 */
export const RECORDABLE = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsMergedByMe',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'issuesClosedByMe',
  'reviewsSubmitted',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'longestStreak',
] as const satisfies readonly MetricId[];
export type RecordableId = (typeof RECORDABLE)[number];

/** Versioned with the schema: changing a relation is a contract change. */
export const RELATIONS_VERSION = 1;

/** `result = a op b` (same period, same scope). Single source for validation and suppression. */
export interface ArithmeticRelation {
  result: MetricId;
  op: 'sum' | 'diff';
  a: MetricId;
  b: MetricId;
}

export const ARITHMETIC: readonly ArithmeticRelation[] = [
  { result: 'linesModified', op: 'sum', a: 'linesAdded', b: 'linesRemoved' },
  { result: 'netGrowth', op: 'diff', a: 'linesAdded', b: 'linesRemoved' },
  { result: 'excludedVolume', op: 'diff', a: 'rawVolume', b: 'adjustedVolume' },
];

/**
 * Exact arithmetic relations: publishing any two members reveals the third, so suppression of
 * one member must propagate to all (complementary suppression).
 */
export const RELATIONS: ReadonlyArray<readonly MetricId[]> = ARITHMETIC.map((r) => [
  r.result,
  r.a,
  r.b,
]);

/** `derived` can be recomputed from `from` (and vice versa for ratios): hide it with them. */
export const DERIVATIONS: ReadonlyArray<{ derived: MetricId; from: readonly MetricId[] }> = [
  { derived: 'avgContributionsPerDay', from: ['officialContributions'] },
  { derived: 'avgCommitsPerActiveDay', from: ['commitsObserved', 'activeDays'] },
  { derived: 'avgPrsPerWeek', from: ['prsCreated'] },
  { derived: 'mergeRate', from: ['prsMergedAuthored', 'prsCreated'] },
  { derived: 'medianPrCycleSeconds', from: ['prsMergedAuthored'] },
  { derived: 'medianIssueResolutionSeconds', from: ['issuesClosedAuthored'] },
];

/** Metrics whose parent period (month/year) is the sum of its children. */
export const ADDITIVE: readonly MetricId[] = (Object.keys(METRICS) as MetricId[]).filter(
  (id) => (METRICS[id] === 'count' && !id.endsWith('Streak')) || id === 'netGrowth',
);

export type MetricUnit =
  'events' | 'contributions' | 'lines' | 'days' | 'events/day' | 'prs/week' | 'percent' | 'seconds';

export const METRIC_UNITS: Record<MetricId, MetricUnit> = {
  officialContributions: 'contributions',
  commitsObserved: 'events',
  prsCreated: 'events',
  prsMergedAuthored: 'events',
  prsMergedByMe: 'events',
  prsClosedUnmerged: 'events',
  issuesCreated: 'events',
  issuesClosedAuthored: 'events',
  issuesClosedByMe: 'events',
  reviewsSubmitted: 'events',
  linesAdded: 'lines',
  linesRemoved: 'lines',
  linesModified: 'lines',
  netGrowth: 'lines',
  rawVolume: 'lines',
  adjustedVolume: 'lines',
  excludedVolume: 'lines',
  activeDays: 'days',
  currentStreak: 'days',
  longestStreak: 'days',
  avgContributionsPerDay: 'events/day',
  avgCommitsPerActiveDay: 'events/day',
  avgPrsPerWeek: 'prs/week',
  mergeRate: 'percent',
  medianPrCycleSeconds: 'seconds',
  medianIssueResolutionSeconds: 'seconds',
};

/**
 * Compatible observed-event metrics that may be summed as "selected events" in #162 grouped
 * comparisons without double-counting overlapping states or mixing official contributions.
 */
export const COMPATIBLE_OBSERVED_EVENTS: readonly MetricId[] = [
  'commitsObserved',
  'prsCreated',
  'issuesCreated',
  'reviewsSubmitted',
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

/** Finite, within the safe numeric range and valid for the metric's nature. */
export function isValidValue(kind: MetricKind, v: number): boolean {
  if (!Number.isFinite(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER) return false;
  switch (kind) {
    case 'count':
      return Number.isSafeInteger(v) && v >= 0;
    case 'signed':
      return Number.isSafeInteger(v);
    case 'decimal':
    case 'duration':
      return v >= 0;
    case 'percent':
      return v >= 0 && v <= 100;
  }
}
