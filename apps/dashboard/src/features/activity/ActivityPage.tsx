import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import type {
  ChartPref,
  ComparePref,
  GranularityPref,
  UrlFilterState,
} from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { buildSeries, comparePeriodsSafe } from '../../shared/data/metrics-helpers.js';
import { formatNumber, metricLabel, tr } from '../../shared/i18n/i18n.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';
import { selectionFor } from '../export/export-utils.js';
import { controlStyle, Field, RangeFields } from './RangeFields.js';
import { SeriesStatsPanel } from './SeriesStatsPanel.js';
import { SelectionSummary } from './SelectionSummary.js';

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

const prevMonth = (m: string): string => {
  const [y, mo] = m.split('-').map(Number) as [number, number];
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
};

/** Comparable pair: the selected year/month (else the latest complete one) vs its predecessor. */
function pickComparison(dataset: PublicDataset, f: UrlFilterState) {
  if (f.compare === 'none') return null;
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
  return comparePeriodsSafe(dataset, f.metric, cur, prev);
}

export function ActivityPage({ dataset, filters, onChange }: ActivityPageProps) {
  const { lang, metric, granularity, chart, compare } = filters;
  const dailyAllowed = dataset.granularity.day === 'available';
  const effectiveGranularity: GranularityPref =
    granularity === 'day' && !dailyAllowed ? 'month' : granularity;
  const selection = selectionFor(dataset, filters);

  const years = Array.from(
    new Set(
      dataset.periods.flatMap((p) =>
        p.period.granularity === 'year' ? [String(p.period.year)] : [],
      ),
    ),
  ).sort((a, b) => b.localeCompare(a));

  const comparison = pickComparison(dataset, filters);

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{tr(lang, 'nav.activity')}</h2>

      {granularity === 'day' && !dailyAllowed && <StateBanner lang={lang} kind="info" />}

      <div
        className="grid grid-cols-1 gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <Field label={tr(lang, 'filter.metric')}>
          <select
            value={metric}
            onChange={(e) => onChange({ metric: e.target.value as MetricId })}
            className="rounded border px-2 py-1.5 text-sm"
            style={controlStyle}
          >
            {EXPLORER_METRICS.map((m) => (
              <option key={m} value={m}>
                {metricLabel(lang, m)}
              </option>
            ))}
          </select>
        </Field>

        <Field label={tr(lang, 'filter.granularity')}>
          <select
            value={effectiveGranularity}
            onChange={(e) => onChange({ granularity: e.target.value as GranularityPref })}
            className="rounded border px-2 py-1.5 text-sm"
            style={controlStyle}
          >
            {dailyAllowed && <option value="day">{tr(lang, 'filter.day')}</option>}
            <option value="month">{tr(lang, 'filter.month')}</option>
            <option value="year">{tr(lang, 'filter.yearGran')}</option>
          </select>
        </Field>

        <RangeFields
          lang={lang}
          filters={filters}
          years={years}
          maxDate={selection.referenceDate}
          onChange={onChange}
        />

        <Field label={tr(lang, 'filter.compare')}>
          <select
            value={compare}
            onChange={(e) => onChange({ compare: e.target.value as ComparePref })}
            className="rounded border px-2 py-1.5 text-sm"
            style={controlStyle}
          >
            <option value="none">{tr(lang, 'filter.none')}</option>
            <option value="prev-month">{tr(lang, 'filter.prevMonth')}</option>
            <option value="prev-year">{tr(lang, 'filter.prevYear')}</option>
          </select>
        </Field>
      </div>

      <SelectionSummary lang={lang} selection={selection} />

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
              {tr(lang, 'status.unavailable')} (
              {tr(lang, `cmp.reason.${comparison.reason ?? 'unavailable'}`)})
            </span>
          )}
        </div>
      )}

      <SeriesStatsPanel lang={lang} metric={metric} points={selection.points} />

      <TimeSeriesChart
        lang={lang}
        title={metricLabel(lang, metric)}
        data={selection.points}
        chartType={chart}
        onChartTypeChange={(next: ChartPref) => onChange({ chart: next })}
      />
    </div>
  );
}
