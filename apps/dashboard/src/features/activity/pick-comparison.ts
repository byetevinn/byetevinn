import type { PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  compareIntervals,
  compareYears,
  type CompareOutcome,
} from '../../shared/data/compare-selection.js';
import { buildSeries, comparePeriodsSafe } from '../../shared/data/metrics-helpers.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';

const prevMonth = (m: string): string => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

/** Preset: the selected year/month (else the latest complete one) vs its predecessor. */
function preset(dataset: PublicDataset, f: UrlFilterState): CompareOutcome | null {
  const gran = f.compare === 'prev-year' ? 'year' : 'month';
  const complete = buildSeries(dataset, f.metric, gran).filter((p) => p.state === 'complete');
  const selected =
    gran === 'year'
      ? f.range === 'year' && f.year
        ? `year:${f.year}`
        : ''
      : f.range === 'month' && f.month
        ? `month:${f.month}`
        : '';
  const cur = selected || complete[complete.length - 1]?.key;
  if (!cur) return null;
  const value = cur.split(':')[1] ?? '';
  const prev = gran === 'year' ? `year:${Number(value) - 1}` : `month:${prevMonth(value)}`;
  const side = (label: string) => ({
    label,
    interval: null,
    total: null,
    counted: 0,
    coverage: 'none' as const,
  });
  return {
    a: side(value),
    b: side(prev.split(':')[1] ?? ''),
    result: comparePeriodsSafe(dataset, f.metric, cur, prev),
  };
}

/** The comparison selected in the URL (preset, two explicit years, or two explicit intervals). */
export function pickComparison(
  dataset: PublicDataset,
  f: UrlFilterState,
  granularity: SeriesGranularity,
): CompareOutcome | null {
  switch (f.compare) {
    case 'none':
      return null;
    case 'years':
      return compareYears(dataset, f.metric, f.ya, f.yb);
    case 'periods':
      return compareIntervals(
        dataset,
        f.metric,
        granularity,
        { start: f.af, end: f.at },
        { start: f.bf, end: f.bt },
      );
    default:
      return preset(dataset, f);
  }
}
