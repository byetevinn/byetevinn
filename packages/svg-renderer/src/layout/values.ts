import type { MetricId, MetricValue, PublicDataset } from '@byetevinn/contracts';
import { formatDuration, formatNumber, t, type Lang } from '@byetevinn/i18n';

export type Period = PublicDataset['periods'][number];

export function findPeriod(
  d: PublicDataset,
  pred: (p: Period['period']) => boolean,
): Period | undefined {
  return d.periods.find((p) => pred(p.period));
}

/** Latest rolling window of the given length (as-of date), or undefined. */
export function rolling(d: PublicDataset, days: 7 | 30 | 90 | 365): Period | undefined {
  return d.periods
    .filter((p) => p.period.granularity === 'rolling' && p.period.days === days)
    .sort((a, b) =>
      (a.period as { asOf: string }).asOf < (b.period as { asOf: string }).asOf ? 1 : -1,
    )[0];
}

/**
 * Text for a cell. Unavailable, suppressed, future and incomplete values are never shown as 0:
 * they get an explicit marker (incomplete keeps its number as a lower bound with a `≥`).
 */
export function show(
  lang: Lang,
  id: MetricId,
  v: MetricValue | undefined,
): { text: string; kind: MetricValue['status'] | 'missing' } {
  if (!v) return { text: t(lang, 'svg.unavailable'), kind: 'missing' };
  if (v.value === null)
    return { text: v.status === 'suppressed' ? '•••' : t(lang, 'svg.unavailable'), kind: v.status };
  const fmt = id.startsWith('median')
    ? formatDuration(lang, v.value)
    : id === 'mergeRate'
      ? `${formatNumber(lang, v.value, 1)}%`
      : formatNumber(lang, v.value, id.startsWith('avg') ? 2 : 0);
  return { text: v.status === 'incomplete' ? `≥ ${fmt}` : fmt, kind: v.status };
}
