import { periodInterval, periodKey, type PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  compareIntervals,
  compareYears,
  type CompareOutcome,
  type CompareSide,
} from '../../shared/data/compare-selection.js';
import { buildSeries, comparePeriodsSafe } from '../../shared/data/metrics-helpers.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';

const prevMonth = (m: string): string => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

function periodSide(
  dataset: PublicDataset,
  key: string,
  metric: UrlFilterState['metric'],
): CompareSide {
  const label = key.split(':')[1] ?? '';
  const rec = dataset.periods.find((p) => periodKey(p.period) === key);
  const m = rec?.metrics[metric];
  const usable = rec?.state === 'complete' && m && (m.status === 'observed' || m.status === 'zero');
  return {
    label,
    interval: rec ? periodInterval(rec.period) : null,
    total: usable ? m.value : null,
    counted: usable ? 1 : 0,
    coverage: usable ? 'exact' : rec ? 'partial' : 'none',
  };
}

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
  return {
    granularity: gran,
    a: periodSide(dataset, cur, f.metric),
    b: periodSide(dataset, prev, f.metric),
    result: comparePeriodsSafe(dataset, f.metric, cur, prev),
  };
}

/**
 * Two explicit intervals. When the chart granularity cannot cover them exactly (e.g. 30 days with
 * monthly bars) and daily data exist, the comparison itself uses days; the outcome states which
 * granularity was used, so the fallback is never silent.
 */
function comparePeriods(
  dataset: PublicDataset,
  f: UrlFilterState,
  granularity: SeriesGranularity,
): CompareOutcome {
  const a = { start: f.af, end: f.at };
  const b = { start: f.bf, end: f.bt };
  const first = compareIntervals(dataset, f.metric, granularity, a, b);
  const exact = first.a.coverage === 'exact' && first.b.coverage === 'exact';
  if (exact || granularity === 'day' || dataset.granularity.day !== 'available') return first;
  const daily = compareIntervals(dataset, f.metric, 'day', a, b);
  return daily.a.coverage === 'exact' && daily.b.coverage === 'exact' ? daily : first;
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
      return comparePeriods(dataset, f, granularity);
    default:
      return preset(dataset, f);
  }
}
