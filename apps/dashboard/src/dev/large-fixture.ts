import {
  addDays,
  type MetricValue,
  type PeriodRecord,
  type PublicDataset,
} from '@byetevinn/contracts';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';

/**
 * Deterministic SYNTHETIC dataset at the scale/shape of a long personal history (62 months, 1833
 * days, 6 years, sparse activity with long zero stretches). No real value is copied: every number
 * comes from the seeded generator below. Preview/benchmark only.
 */
const DAYS = 1833;
const END = '2026-12-03';
export const GAP_MONTH = '2023-06';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Counts = Record<(typeof FIELDS)[number], number>;
const FIELDS = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'reviewsSubmitted',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
  'activeDays',
] as const;

/** Internally consistent counters (the contract validates relations between metrics). */
function dayCounts(commits: number): Counts {
  const prs = Math.round(commits / 6);
  const issues = Math.round(commits / 12);
  const reviews = Math.round(commits / 10);
  const added = commits * 40;
  const removed = commits * 15;
  const extra = commits * 5;
  return {
    officialContributions: commits + prs + issues + reviews,
    commitsObserved: commits,
    prsCreated: prs,
    prsMergedAuthored: prs,
    prsClosedUnmerged: 0,
    issuesCreated: issues,
    issuesClosedAuthored: issues,
    reviewsSubmitted: reviews,
    linesAdded: added,
    linesRemoved: removed,
    linesModified: added + removed,
    netGrowth: added - removed,
    rawVolume: added + removed + extra,
    adjustedVolume: added + removed,
    excludedVolume: extra,
    activeDays: commits > 0 ? 1 : 0,
  };
}

const sumCounts = (list: readonly Counts[]): Counts => {
  const out = dayCounts(0);
  for (const f of FIELDS) out[f] = list.reduce((s, c) => s + c[f], 0);
  return out;
};

function toMetrics(c: Counts, state: 'complete' | 'partial'): PeriodRecord['metrics'] {
  const out: Record<string, MetricValue> = {};
  for (const f of FIELDS) {
    const v = c[f];
    out[f] =
      state === 'partial'
        ? { status: 'partial', value: v }
        : v === 0 && f !== 'netGrowth'
          ? { status: 'zero', value: 0 }
          : { status: 'observed', value: v };
  }
  return out as PeriodRecord['metrics'];
}

export function largeSyntheticDataset(): PublicDataset {
  const base = visualPreviewDataset();
  const rand = rng(20261204);
  const start = addDays(END, -(DAYS - 1));
  const days: PeriodRecord[] = [];
  const counts = new Map<string, Counts[]>();
  for (let i = 0; i < DAYS; i++) {
    const date = addDays(start, i);
    const burst = Math.floor(i / 30) % 12 < 2; // two active months per year, the rest sparse
    const c = dayCounts(rand() < (burst ? 0.7 : 0.03) ? 1 + Math.floor(rand() * 8) : 0);
    const st = date === END ? 'partial' : 'complete'; // the snapshot day is still open
    days.push({ period: { granularity: 'day', date }, state: st, metrics: toMetrics(c, st) });
    for (const key of [`month:${date.slice(0, 7)}`, `year:${date.slice(0, 4)}`])
      counts.set(key, [...(counts.get(key) ?? []), c]);
  }
  const aggregates: PeriodRecord[] = [];
  for (const [key, list] of counts) {
    const [kind, v] = key.split(':') as [string, string];
    const state = v === END.slice(0, 7) || v === END.slice(0, 4) ? 'partial' : 'complete';
    const period =
      kind === 'month'
        ? ({ granularity: 'month', month: v } as const)
        : ({ granularity: 'year', year: Number(v) } as const);
    const metrics = toMetrics(sumCounts(list), state);
    // One suppressed month (a real gap): the chart must show a gap, never a zero.
    if (v === GAP_MONTH) metrics.commitsObserved = { status: 'suppressed', value: null };
    aggregates.push({ period, state, metrics });
  }
  return {
    ...base,
    generatedAt: `${END}T12:00:00Z`,
    periods: [
      ...base.periods.filter(
        (p) => p.period.granularity === 'rolling' || p.period.granularity === 'history',
      ),
      ...aggregates,
      ...days,
    ],
    records: [],
  };
}
