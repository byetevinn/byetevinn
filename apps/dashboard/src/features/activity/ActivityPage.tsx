import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import type {
  ChartPref,
  ComparePref,
  GranularityPref,
  RangePref,
  UrlFilterState,
} from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import {
  buildSeries,
  comparePeriodsSafe,
  type SeriesPoint,
} from '../../shared/data/metrics-helpers.js';
import { formatNumber, metricLabel, tr } from '../../shared/i18n/i18n.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';

interface ActivityPageProps {
  dataset: PublicDataset;
  filters: UrlFilterState;
  onChange: (patch: Partial<UrlFilterState>) => void;
}

const EXPLORER_METRICS: readonly MetricId[] = [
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
];

function filterByRange(
  points: readonly SeriesPoint[],
  range: RangePref,
  year: string,
): SeriesPoint[] {
  if (range === 'year' && year) return points.filter((p) => p.label.startsWith(year));
  if (range === '30d') return points.slice(-2);
  if (range === '365d') return points.slice(-12);
  return [...points];
}

export function ActivityPage({ dataset, filters, onChange }: ActivityPageProps) {
  const { lang, metric, granularity, range, chart, compare, year } = filters;
  const dailyAllowed = dataset.granularity.day === 'available';
  const effectiveGranularity: GranularityPref =
    granularity === 'day' && !dailyAllowed ? 'month' : granularity;
  const rawSeries = buildSeries(dataset, metric, effectiveGranularity);
  const series = filterByRange(rawSeries, range, year);

  const years = Array.from(
    new Set(
      dataset.periods
        .filter((p) => p.period.granularity === 'year')
        .map((p) => (p.period.granularity === 'year' ? String(p.period.year) : '')),
    ),
  ).sort((a, b) => b.localeCompare(a));

  const cmpGran = compare === 'prev-year' ? 'year' : 'month';
  const cmpSeries = buildSeries(dataset, metric, cmpGran);
  const comparison =
    compare !== 'none' && cmpSeries.length >= 2
      ? comparePeriodsSafe(
          dataset,
          metric,
          cmpSeries[cmpSeries.length - 1]!.key,
          cmpSeries[cmpSeries.length - 2]!.key,
        )
      : null;

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{tr(lang, 'nav.activity')}</h2>

      {granularity === 'day' && !dailyAllowed && <StateBanner lang={lang} kind="info" />}

      <div
        className="grid grid-cols-1 gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'filter.metric')}</span>
          <select
            value={metric}
            onChange={(e) => onChange({ metric: e.target.value as MetricId })}
            className="rounded border px-2 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {EXPLORER_METRICS.map((m) => (
              <option key={m} value={m}>
                {metricLabel(lang, m)}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'filter.granularity')}</span>
          <select
            value={effectiveGranularity}
            onChange={(e) => onChange({ granularity: e.target.value as GranularityPref })}
            className="rounded border px-2 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {dailyAllowed && <option value="day">{tr(lang, 'filter.day')}</option>}
            <option value="month">{tr(lang, 'filter.month')}</option>
            <option value="year">{tr(lang, 'filter.yearGran')}</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'filter.range')}</span>
          <select
            value={range}
            onChange={(e) => onChange({ range: e.target.value as RangePref })}
            className="rounded border px-2 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="30d">{tr(lang, 'filter.30d')}</option>
            <option value="365d">{tr(lang, 'filter.365d')}</option>
            <option value="history">{tr(lang, 'filter.history')}</option>
            {years.length > 0 && <option value="year">{tr(lang, 'filter.year')}</option>}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'filter.compare')}</span>
          <select
            value={compare}
            onChange={(e) => onChange({ compare: e.target.value as ComparePref })}
            className="rounded border px-2 py-1.5 text-sm"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: 'var(--border)',
              color: 'var(--text)',
            }}
          >
            <option value="none">{tr(lang, 'filter.none')}</option>
            <option value="prev-month">{tr(lang, 'filter.prevMonth')}</option>
            <option value="prev-year">{tr(lang, 'filter.prevYear')}</option>
          </select>
        </label>
      </div>

      {comparison && (
        <div
          className="rounded-lg border px-4 py-2 text-xs tabular-nums"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          {comparison.comparable && comparison.delta !== null ? (
            <span>
              Δ {comparison.delta >= 0 ? '+' : ''}
              {formatNumber(lang, comparison.delta)}
              {comparison.ratioPercent !== null
                ? ` (${comparison.ratioPercent >= 0 ? '+' : ''}${formatNumber(lang, comparison.ratioPercent, 1)}%)`
                : ''}
            </span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>
              {tr(lang, 'status.unavailable')} ({comparison.reason})
            </span>
          )}
        </div>
      )}

      <TimeSeriesChart
        lang={lang}
        title={metricLabel(lang, metric)}
        data={series}
        chartType={chart}
        onChartTypeChange={(next: ChartPref) => onChange({ chart: next })}
      />
    </div>
  );
}
