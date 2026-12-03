import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { buildSeries, findPeriod, formatMetricValue } from '../../shared/data/metrics-helpers.js';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';

interface CodePageProps {
  dataset: PublicDataset;
  lang: Lang;
}

const CODE_IDS: readonly MetricId[] = [
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
];

export function CodePage({ dataset, lang }: CodePageProps) {
  const history = findPeriod(dataset, (p) => p.granularity === 'history');
  const raw = formatMetricValue(lang, 'rawVolume', history?.metrics.rawVolume).raw;
  const excl = formatMetricValue(lang, 'excludedVolume', history?.metrics.excludedVolume).raw;
  const exclPct = raw !== null && raw > 0 && excl !== null ? (excl / raw) * 100 : null;
  const series = buildSeries(dataset, 'adjustedVolume', 'month');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.code')}</h2>
        {exclPct !== null && (
          <span
            className="rounded border px-2.5 py-1 text-xs tabular-nums"
            style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
          >
            {metricLabel(lang, 'excludedVolume')}: {formatNumber(lang, exclPct, 1)}%
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {CODE_IDS.map((id) => (
          <MetricCard key={id} lang={lang} id={id} value={history?.metrics[id]} />
        ))}
      </div>

      <TimeSeriesChart
        lang={lang}
        title={`${metricLabel(lang, 'adjustedVolume')} (${tr(lang, 'filter.month')})`}
        data={series}
        chartType="bar"
        color="var(--accent)"
      />
    </div>
  );
}
