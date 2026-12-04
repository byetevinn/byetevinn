import { periodInterval, type MetricId, type PublicDataset } from '@byetevinn/contracts';
import { comparePeriodsSafe, type PeriodRow } from '../../shared/data/metrics-helpers.js';

export const DEFAULT_OVERVIEW_PERIOD = '30d';

export interface OverviewPeriod {
  key: string;
  row: PeriodRow | undefined;
  interval: { start: string; end: string } | null;
  /** Published predecessor key for a comparison (calendar year/month only; rolling windows have none). */
  previousKey: string | null;
}

/** Published periods a user may choose, newest first (only what the snapshot really contains). */
export function overviewChoices(dataset: PublicDataset): { years: string[]; months: string[] } {
  const pick = (g: 'year' | 'month'): string[] =>
    dataset.periods
      .flatMap((p) =>
        p.period.granularity === 'year' && g === 'year'
          ? [String(p.period.year)]
          : p.period.granularity === 'month' && g === 'month'
            ? [p.period.month]
            : [],
      )
      .sort((a, b) => b.localeCompare(a));
  return { years: pick('year'), months: pick('month') };
}

const prevMonth = (m: string): string => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

/**
 * Resolves the Overview period against PUBLISHED records only: a month is never split into days and
 * a missing record is reported as absent, never estimated. Default: the rolling 30 days.
 */
export function resolveOverviewPeriod(dataset: PublicDataset, ovp: string): OverviewPeriod {
  const [kind, value = ''] = ovp.split(':');
  const find = (pred: (p: PeriodRow['period']) => boolean): PeriodRow | undefined =>
    dataset.periods.find((r) => pred(r.period));
  let row: PeriodRow | undefined;
  let previousKey: string | null = null;
  if (kind === 'year') {
    row = find((p) => p.granularity === 'year' && String(p.year) === value);
    previousKey = `year:${Number(value) - 1}`;
  } else if (kind === 'month') {
    row = find((p) => p.granularity === 'month' && p.month === value);
    previousKey = `month:${prevMonth(value)}`;
  } else {
    const days = ovp === '365d' ? 365 : 30;
    row = find((p) => p.granularity === 'rolling' && p.days === days);
  }
  return { key: ovp, row, interval: row ? periodInterval(row.period) : null, previousKey };
}

/** KPI comparison with the previous calendar period, or null when the period type has none. */
export function kpiComparison(dataset: PublicDataset, metric: MetricId, period: OverviewPeriod) {
  return period.previousKey && period.key !== DEFAULT_OVERVIEW_PERIOD
    ? comparePeriodsSafe(dataset, metric, period.key, period.previousKey)
    : null;
}
