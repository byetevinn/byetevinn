import type { PeriodSeries } from '../data/period-series.js';
import { tr, type Lang } from '../i18n/i18n.js';

/** One line saying which granularity and civil interval the charts of the area show (said once). */
export function PeriodChartScope({ lang, series }: { lang: Lang; series: PeriodSeries }) {
  const range = series.represented
    ? `${series.represented.start} – ${series.represented.end}`
    : tr(lang, 'pg.none');
  const boundary =
    series.requested &&
    series.represented &&
    (series.requested.start !== series.represented.start ||
      series.requested.end !== series.represented.end) &&
    (series.granularity === 'month' || series.granularity === 'year');
  return (
    <p className="text-xs" style={{ color: 'var(--text-muted)' }} data-testid="period-chart-scope">
      {tr(lang, 'pg.scope')}: {tr(lang, `pg.${series.granularity}`)} · {range}
      {series.fallback && ` · ${tr(lang, 'pg.fallback')}`}
      {boundary && ` · ${tr(lang, 'pg.boundary')}`}
    </p>
  );
}
