import type { MetricId, MetricValue, PeriodRecord, PublicDataset, RecordableId } from '../index.js';

export const obs = (value: number): MetricValue => ({ status: 'observed', value });
export const zero: MetricValue = { status: 'zero', value: 0 };
export const unavail: MetricValue = { status: 'unavailable', value: null };
export const supp: MetricValue = { status: 'suppressed', value: null };

const ADDITIVE_FIELDS: readonly MetricId[] = [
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
];

export function buildMetrics(
  commits: number,
  prsCreated: number,
  prsMerged: number,
  issuesCreated: number,
  issuesClosed: number,
  reviews: number | null,
  added: number,
  removed: number,
  rawExtra: number,
  activeDays: number,
  totalDays: number,
  state: 'complete' | 'partial',
  withRates = true,
): PeriodRecord['metrics'] {
  const st = (v: number): MetricValue =>
    state === 'partial' ? { status: 'partial', value: v } : v === 0 ? zero : obs(v);
  const raw = added + removed + rawExtra;
  const adjusted = added + removed;
  const reviewsContrib = reviews !== null && reviews > 0 ? reviews : 0;
  return {
    officialContributions: st(commits + prsCreated + reviewsContrib + issuesCreated),
    commitsObserved: st(commits),
    prsCreated: st(prsCreated),
    prsMergedAuthored: st(prsMerged),
    prsClosedUnmerged: st(Math.max(0, prsCreated - prsMerged - 1)),
    issuesCreated: st(issuesCreated),
    issuesClosedAuthored: st(issuesClosed),
    reviewsSubmitted: reviews === null ? unavail : reviews === -1 ? supp : st(reviews),
    linesAdded: st(added),
    linesRemoved: st(removed),
    linesModified: st(adjusted),
    netGrowth:
      state === 'partial' ? { status: 'partial', value: added - removed } : obs(added - removed),
    rawVolume: st(raw),
    adjustedVolume: st(adjusted),
    excludedVolume: st(raw - adjusted),
    activeDays: st(activeDays),
    ...(state === 'complete' &&
      withRates && {
        mergeRate: obs(prsCreated > 0 ? Math.round((prsMerged / prsCreated) * 1000) / 10 : 0),
        avgContributionsPerDay: obs(Math.round(((commits + prsCreated) / totalDays) * 100) / 100),
        avgCommitsPerActiveDay: obs(
          activeDays > 0 ? Math.round((commits / activeDays) * 100) / 100 : 0,
        ),
        avgPrsPerWeek: obs(Math.round((prsCreated / (totalDays / 7)) * 100) / 100),
        medianPrCycleSeconds: obs(4200 + (commits % 5) * 600),
        medianIssueResolutionSeconds: obs(28800 + (issuesClosed % 4) * 3600),
      }),
  };
}

export function sumFromChildren(
  children: readonly PeriodRecord[],
  state: 'complete' | 'partial',
  totalDays: number,
): PeriodRecord['metrics'] {
  const out: PeriodRecord['metrics'] = {};
  for (const id of ADDITIVE_FIELDS) {
    const vals = children.map((c) => c.metrics[id]);
    if (vals.some((v) => !v || v.value === null)) {
      out[id] = state === 'partial' ? { status: 'incomplete', value: null } : unavail;
      continue;
    }
    const sum = vals.reduce((acc, v) => acc + (v?.value ?? 0), 0);
    out[id] =
      state === 'partial'
        ? { status: 'partial', value: sum }
        : sum === 0 && id !== 'netGrowth'
          ? zero
          : obs(sum);
  }
  const commits = out.commitsObserved?.value ?? 0;
  const prsCreated = out.prsCreated?.value ?? 0;
  const prsMerged = out.prsMergedAuthored?.value ?? 0;
  const activeDays = out.activeDays?.value ?? 0;
  if (state === 'complete') {
    out.mergeRate = obs(prsCreated > 0 ? Math.round((prsMerged / prsCreated) * 1000) / 10 : 0);
    out.avgContributionsPerDay = obs(Math.round(((commits + prsCreated) / totalDays) * 100) / 100);
    out.avgCommitsPerActiveDay = obs(
      activeDays > 0 ? Math.round((commits / activeDays) * 100) / 100 : 0,
    );
    out.avgPrsPerWeek = obs(Math.round((prsCreated / (totalDays / 7)) * 100) / 100);
    out.medianPrCycleSeconds = obs(4800);
    out.medianIssueResolutionSeconds = obs(32400);
  }
  return out;
}

export function maxRecord(
  periods: readonly PeriodRecord[],
  metric: RecordableId,
  granularity: 'day' | 'month',
): PublicDataset['records'][number] {
  const matching = periods.filter(
    (p) =>
      p.period.granularity === granularity &&
      p.state === 'complete' &&
      typeof p.metrics[metric]?.value === 'number',
  );
  const max = Math.max(...matching.map((p) => p.metrics[metric]!.value as number));
  const winners = matching
    .filter((p) => p.metrics[metric]!.value === max)
    .map((p) =>
      p.period.granularity === 'day'
        ? p.period.date
        : p.period.granularity === 'month'
          ? p.period.month
          : '',
    );
  return {
    metric,
    window: { kind: 'history' },
    granularity,
    status: 'observed',
    value: max,
    periods: winners.slice(0, 10),
    tieCount: winners.length,
    coverage: { from: '2024-01-01', to: '2026-02-04', complete: true },
  };
}
