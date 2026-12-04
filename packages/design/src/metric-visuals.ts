import type { Theme } from './index.js';

export type MetricIconName =
  | 'Sparkles'
  | 'GitCommitHorizontal'
  | 'GitPullRequest'
  | 'GitMerge'
  | 'GitPullRequestClosed'
  | 'CircleDot'
  | 'CheckCircle2'
  | 'MessageSquareCode'
  | 'FilePlus2'
  | 'FileMinus2'
  | 'FileDiff'
  | 'Scale'
  | 'Layers'
  | 'SlidersHorizontal'
  | 'FilterX'
  | 'CalendarCheck'
  | 'Flame'
  | 'Trophy'
  | 'Activity'
  | 'BarChart3'
  | 'Gauge'
  | 'Percent'
  | 'Clock'
  | 'Timer';

export interface MetricVisualSpec {
  icon: MetricIconName;
  color: { dark: string; light: string };
  /** Clean 24x24 viewBox SVG path primitives (stroke-based, 1.75px stroke). */
  svgPaths: readonly string[];
}

const BLUE = { dark: '#58a6ff', light: '#0969da' } as const;
const SKY = { dark: '#79c0ff', light: '#0550ae' } as const;
const GREEN = { dark: '#3fb950', light: '#1a7f37' } as const;
const VIOLET = { dark: '#a371f7', light: '#8250df' } as const;
const RED = { dark: '#f85149', light: '#cf222e' } as const;
const AMBER = { dark: '#d29922', light: '#7d5200' } as const;
const GOLD = { dark: '#e3b341', light: '#7d5200' } as const;
const NEUTRAL = { dark: '#8b949e', light: '#57606a' } as const;

const P = {
  sparkles: ['M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z', 'M5 3v4M3 5h4'],
  commit: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M3 12h6m6 0h6'],
  prOpen: [
    'M6 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M6 8v10',
    'M18 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M13 6h3a2 2 0 0 1 2 2v10',
  ],
  prMerge: [
    'M6 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M6 8v10',
    'M18 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M6 8c0 5 4 7 12 10',
  ],
  prClosed: [
    'M6 6a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M6 8v10',
    'M18 22a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
    'M15 4l6 6m0-6l-6 6',
  ],
  issueOpen: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z'],
  issueClosed: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M9 12l2 2 4-4'],
  review: [
    'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    'M10 8l-2 2 2 2m4-4l2 2-2 2',
  ],
  filePlus: [
    'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
    'M14 2v6h6M12 18v-6m-3 3h6',
  ],
  fileMinus: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6M9 15h6'],
  fileDiff: [
    'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z',
    'M14 2v6h6M9 12h6m-3-3v6m-3 3h6',
  ],
  scale: ['M12 3v18M5 7h14', 'M3 14l2-5 2 5a2 2 0 0 1-4 0zm14 0l2-5 2 5a2 2 0 0 1-4 0z'],
  layers: ['M12 2L2 7l10 5 10-5z', 'M2 12l10 5 10-5', 'M2 17l10 5 10-5'],
  sliders: ['M4 6h16M4 12h16M4 18h16', 'M9 4v4m6 2v4m-4 2v4'],
  filterX: ['M22 3H2l8 9.46V19l4 2v-8.54z', 'M17 14l4 4m0-4l-4 4'],
  calendarCheck: ['M3 6h18v15H3z', 'M8 2v4m8-4v4M3 10h18', 'M9 15l2 2 4-4'],
  flame: ['M12 2c2 4 6 6 6 11a6 6 0 1 1-12 0c0-3 2-5 3-7 0 2 1.5 3 3 3 0-3 0-5 0-7z'],
  trophy: [
    'M6 9H4a2 2 0 0 1-2-2V5h4m12 4h2a2 2 0 0 0 2-2V5h-4',
    'M6 4h12v6a6 6 0 0 1-12 0z',
    'M12 16v4m-4 0h8',
  ],
  activity: ['M22 12h-4l-3 9L9 3l-3 9H2'],
  barChart: ['M3 3v18h18', 'M18 17V9m-5 8V5m-5 12v-4'],
  gauge: ['M12 14l4-4', 'M3.34 19a10 10 0 1 1 17.32 0'],
  percent: [
    'M19 5L5 19',
    'M6.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm11 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  ],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  timer: ['M10 2h4m-2 12l3-3', 'M12 22a8 8 0 1 0 0-16 8 8 0 0 0 0 16z'],
} as const;

export const METRIC_VISUAL_CATALOG = {
  officialContributions: { icon: 'Sparkles', color: GREEN, svgPaths: P.sparkles },
  commitsObserved: { icon: 'GitCommitHorizontal', color: BLUE, svgPaths: P.commit },
  prsCreated: { icon: 'GitPullRequest', color: GREEN, svgPaths: P.prOpen },
  prsMergedAuthored: { icon: 'GitMerge', color: VIOLET, svgPaths: P.prMerge },
  prsMergedByMe: { icon: 'GitMerge', color: VIOLET, svgPaths: P.prMerge },
  prsClosedUnmerged: { icon: 'GitPullRequestClosed', color: RED, svgPaths: P.prClosed },
  issuesCreated: { icon: 'CircleDot', color: GREEN, svgPaths: P.issueOpen },
  issuesClosedAuthored: { icon: 'CheckCircle2', color: VIOLET, svgPaths: P.issueClosed },
  issuesClosedByMe: { icon: 'CheckCircle2', color: VIOLET, svgPaths: P.issueClosed },
  reviewsSubmitted: { icon: 'MessageSquareCode', color: SKY, svgPaths: P.review },
  linesAdded: { icon: 'FilePlus2', color: GREEN, svgPaths: P.filePlus },
  linesRemoved: { icon: 'FileMinus2', color: RED, svgPaths: P.fileMinus },
  linesModified: { icon: 'FileDiff', color: VIOLET, svgPaths: P.fileDiff },
  netGrowth: { icon: 'Scale', color: BLUE, svgPaths: P.scale },
  rawVolume: { icon: 'Layers', color: NEUTRAL, svgPaths: P.layers },
  adjustedVolume: { icon: 'SlidersHorizontal', color: GREEN, svgPaths: P.sliders },
  excludedVolume: { icon: 'FilterX', color: AMBER, svgPaths: P.filterX },
  activeDays: { icon: 'CalendarCheck', color: GREEN, svgPaths: P.calendarCheck },
  currentStreak: { icon: 'Flame', color: AMBER, svgPaths: P.flame },
  longestStreak: { icon: 'Trophy', color: GOLD, svgPaths: P.trophy },
  avgContributionsPerDay: { icon: 'Gauge', color: SKY, svgPaths: P.gauge },
  avgCommitsPerActiveDay: { icon: 'BarChart3', color: SKY, svgPaths: P.barChart },
  avgPrsPerWeek: { icon: 'Activity', color: SKY, svgPaths: P.activity },
  mergeRate: { icon: 'Percent', color: VIOLET, svgPaths: P.percent },
  medianPrCycleSeconds: { icon: 'Clock', color: AMBER, svgPaths: P.clock },
  medianIssueResolutionSeconds: { icon: 'Timer', color: AMBER, svgPaths: P.timer },
} as const satisfies Record<string, MetricVisualSpec>;

export type VisualMetricId = keyof typeof METRIC_VISUAL_CATALOG;

export function getMetricVisual(id: string): MetricVisualSpec {
  return (
    (METRIC_VISUAL_CATALOG as Record<string, MetricVisualSpec>)[id] ?? {
      icon: 'Activity',
      color: BLUE,
      svgPaths: P.activity,
    }
  );
}

export function metricSemanticColor(id: string, theme: Theme): string {
  return getMetricVisual(id).color[theme];
}
