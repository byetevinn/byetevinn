import type { MetricId } from '@byetevinn/contracts';
import type { SeriesPoint } from '../../shared/data/metrics-helpers.js';
import { formatNumber, tr, type Lang } from '../../shared/i18n/i18n.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { seriesStats } from '../../shared/data/series-stats.js';

interface Props {
  lang: Lang;
  metric: MetricId;
  points: readonly SeriesPoint[];
  /** Names the series when several are shown (multi-selection). */
  title?: string;
}

export function SeriesStatsPanel({ lang, metric, points, title }: Props) {
  const s = seriesStats(metric, points);
  const none = tr(lang, 'value.unavailable');
  const num = (v: number | null): string => (v === null ? none : formatNumber(lang, v, 1));
  return (
    <dl
      className="grid grid-cols-2 gap-3 rounded-lg border px-4 py-3 text-xs sm:grid-cols-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={title ? `${tr(lang, 'stats.title')}: ${title}` : tr(lang, 'stats.title')}
    >
      <div>
        <dt style={{ color: 'var(--text-muted)' }}>{tr(lang, 'stats.total')}</dt>
        <dd className="text-base font-semibold tabular-nums">
          {s.additive ? num(s.total) : tr(lang, 'stats.notAdditive')}
        </dd>
      </div>
      <div>
        <dt style={{ color: 'var(--text-muted)' }}>{tr(lang, 'stats.average')}</dt>
        <dd className="text-base font-semibold tabular-nums">
          {s.additive ? num(s.average) : tr(lang, 'stats.notAdditive')}
        </dd>
      </div>
      <div>
        <dt style={{ color: 'var(--text-muted)' }}>{tr(lang, 'stats.highlight')}</dt>
        <dd className="text-base font-semibold tabular-nums">
          {s.highlight ? `${s.highlight.labels.join(', ')} (${num(s.highlight.value)})` : none}
        </dd>
      </div>
      <div>
        <dt style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'stats.counted')} <HelpTip lang={lang} topic="status" />
        </dt>
        <dd className="tabular-nums">
          {s.counted}
          {s.excluded > 0 ? ` · ${tr(lang, 'stats.excluded')}: ${s.excluded}` : ''}
        </dd>
      </div>
    </dl>
  );
}
