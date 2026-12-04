import type { MetricId } from '@byetevinn/contracts';
import type { SeriesPoint } from '../../shared/data/metrics-helpers.js';

/** Metrics whose values add up across periods. Rates, medians, averages and streaks never do. */
const ADDITIVE: ReadonlySet<MetricId> = new Set<MetricId>([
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
  'excludedVolume',
  'activeDays',
]);

export interface SeriesStats {
  /** Periods that contribute (complete, with an observed value or a zero). */
  counted: number;
  /** Periods shown but NOT counted: partial, incomplete, unavailable, suppressed or future. */
  excluded: number;
  additive: boolean;
  total: number | null;
  average: number | null;
  /** Period label(s) with the highest value (all ties, never an arbitrary one) and that value. */
  highlight: { labels: string[]; value: number } | null;
}

/**
 * Totals, averages and highlights for the SELECTED points only (same selection as chart, table, CSV
 * and JSON). Partial periods are never mixed into totals or averages, and unavailable or suppressed
 * values are never read as zero.
 */
export function seriesStats(metric: MetricId, points: readonly SeriesPoint[]): SeriesStats {
  const used = points.filter(
    (p) =>
      p.value !== null &&
      p.state === 'complete' &&
      (p.metricStatus === 'observed' || p.metricStatus === 'zero'),
  );
  const additive = ADDITIVE.has(metric);
  const values = used.map((p) => p.value as number);
  const total = additive && used.length > 0 ? values.reduce((a, b) => a + b, 0) : null;
  const max = values.length > 0 ? Math.max(...values) : null;
  return {
    counted: used.length,
    excluded: points.length - used.length,
    additive,
    total,
    average: additive && total !== null ? total / used.length : null,
    highlight:
      max === null
        ? null
        : { labels: used.filter((p) => p.value === max).map((p) => p.label), value: max },
  };
}
