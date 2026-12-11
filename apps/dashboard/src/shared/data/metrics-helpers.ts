import {
  periodInterval,
  periodKey,
  type MetricId,
  type MetricValue,
  type PublicDataset,
} from '@byetevinn/contracts';
import { formatNumber, tr, type Lang } from '../i18n/i18n.js';

export type PeriodRow = PublicDataset['periods'][number];

export interface FormattedValue {
  kind: MetricValue['status'];
  text: string;
  raw: number | null;
}

export function findPeriod(
  d: PublicDataset,
  pred: (p: PeriodRow['period']) => boolean,
): PeriodRow | undefined {
  return d.periods.find((row) => pred(row.period));
}

export function formatMetricValue(
  lang: Lang,
  id: MetricId,
  v: MetricValue | undefined,
): FormattedValue {
  if (!v || v.status === 'unavailable')
    return { kind: 'unavailable', text: tr(lang, 'value.unavailable'), raw: null };
  if (v.status === 'suppressed') return { kind: 'suppressed', text: '•••', raw: null };
  if (v.status === 'future') return { kind: 'future', text: '—', raw: null };
  if (v.value === null) return { kind: v.status, text: tr(lang, 'value.unavailable'), raw: null };
  const n = v.value;
  if (id === 'mergeRate') {
    const partial = v.status === 'partial' || v.status === 'incomplete';
    const pct = `${formatNumber(lang, n, 1)}%`;
    return { kind: v.status, text: partial ? `≥ ${pct}` : pct, raw: n };
  }
  if (id === 'medianPrCycleSeconds' || id === 'medianIssueResolutionSeconds') {
    const hours = n / 3600;
    return { kind: v.status, text: `${formatNumber(lang, hours, 1)} h`, raw: n };
  }
  if (id === 'avgCommitsPerActiveDay' || id === 'avgPrsPerWeek') {
    return { kind: v.status, text: formatNumber(lang, n, 1), raw: n };
  }
  const formatted = formatNumber(lang, n);
  const partial = v.status === 'partial' || v.status === 'incomplete';
  return { kind: v.status, text: partial ? `≥ ${formatted}` : formatted, raw: n };
}

export interface SafeComparison {
  comparable: boolean;
  delta: number | null;
  ratioPercent: number | null;
  reason?: string;
}

/** Browser-safe period comparison: never divides by zero, never compares partial/future/unequal durations. */
export function comparePeriodsSafe(
  d: PublicDataset,
  metric: MetricId,
  currentKey: string,
  previousKey: string,
): SafeComparison {
  const cur = d.periods.find((p) => periodKey(p.period) === currentKey);
  const prev = d.periods.find((p) => periodKey(p.period) === previousKey);
  if (!cur || !prev)
    return { comparable: false, delta: null, ratioPercent: null, reason: 'missing' };
  if (cur.period.granularity === 'history' || prev.period.granularity === 'history') {
    return { comparable: false, delta: null, ratioPercent: null, reason: 'history' };
  }
  if (cur.state !== 'complete' || prev.state !== 'complete') {
    return { comparable: false, delta: null, ratioPercent: null, reason: 'incomplete' };
  }
  const a = cur.metrics[metric];
  const b = prev.metrics[metric];
  if (
    !a ||
    !b ||
    (a.status !== 'observed' && a.status !== 'zero') ||
    (b.status !== 'observed' && b.status !== 'zero')
  ) {
    return { comparable: false, delta: null, ratioPercent: null, reason: 'unavailable' };
  }
  const ia = periodInterval(cur.period);
  const ib = periodInterval(prev.period);
  const da = Date.parse(`${ia.end}T00:00:00Z`) - Date.parse(`${ia.start}T00:00:00Z`);
  const db = Date.parse(`${ib.end}T00:00:00Z`) - Date.parse(`${ib.start}T00:00:00Z`);
  if (da !== db) return { comparable: false, delta: null, ratioPercent: null, reason: 'duration' };
  const delta = a.value - b.value;
  return {
    comparable: true,
    delta,
    ratioPercent: b.value > 0 ? (delta / b.value) * 100 : null,
  };
}

export interface SeriesPoint {
  key: string;
  label: string;
  value: number | null;
  state: PeriodRow['state'];
  metricStatus: MetricValue['status'];
}

export function buildSeries(
  d: PublicDataset,
  metric: MetricId,
  granularity: 'day' | 'month' | 'year',
): SeriesPoint[] {
  return d.periods
    .filter((p) => p.period.granularity === granularity)
    .map((p) => {
      const k = periodKey(p.period);
      const label =
        p.period.granularity === 'day'
          ? p.period.date
          : p.period.granularity === 'month'
            ? p.period.month
            : p.period.granularity === 'year'
              ? String(p.period.year)
              : k;
      const m = p.metrics[metric];
      const numeric =
        m &&
        (m.status === 'observed' ||
          m.status === 'zero' ||
          m.status === 'partial' ||
          m.status === 'incomplete') &&
        m.value !== null
          ? m.value
          : null;
      return {
        key: k,
        label,
        value: numeric,
        state: p.state,
        metricStatus: m?.status ?? 'unavailable',
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}
