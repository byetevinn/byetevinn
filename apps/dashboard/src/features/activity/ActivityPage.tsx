import type { ReactNode } from 'react';
import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import {
  useOptionalTheme,
  type ChartPref,
  type GranularityPref,
  type UrlFilterState,
} from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, tr } from '../../shared/i18n/i18n.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';
import { selectionFor } from '../export/export-utils.js';
import { CompareFields } from './CompareFields.js';
import { ComparisonPanel } from './ComparisonPanel.js';
import { pickComparison } from './pick-comparison.js';
import { controlStyle, Field, RangeFields } from './RangeFields.js';
import { SeriesStatsPanel } from './SeriesStatsPanel.js';
import { SelectionSummary } from './SelectionSummary.js';

interface ActivityPageProps {
  dataset: PublicDataset;
  filters: UrlFilterState;
  onChange: (patch: Partial<UrlFilterState>) => void;
  exportControl?: ReactNode;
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

export function ActivityPage({ dataset, filters, onChange, exportControl }: ActivityPageProps) {
  const theme = useOptionalTheme();
  const { lang, metric, granularity, chart } = filters;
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

  const comparison = pickComparison(dataset, filters, selection.granularity);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'nav.activity')}</h2>
        {exportControl}
      </div>

      {granularity === 'day' && !dailyAllowed && <StateBanner lang={lang} kind="info" />}

      <div
        className="grid grid-cols-1 gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-4"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <Field label={tr(lang, 'filter.metric')}>
          <select
            value={metric}
            onChange={(e) => onChange({ metric: e.target.value as MetricId })}
            className="ui-control rounded border px-2 py-1.5 text-sm"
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
            className="ui-control rounded border px-2 py-1.5 text-sm"
            style={controlStyle}
          >
            {dailyAllowed && <option value="day">{tr(lang, 'filter.day')}</option>}
            <option value="month">{tr(lang, 'filter.month')}</option>
            <option value="year">{tr(lang, 'filter.yearGran')}</option>
          </select>
        </Field>

        <RangeFields lang={lang} dataset={dataset} filters={filters} onChange={onChange} />

        <CompareFields
          lang={lang}
          dataset={dataset}
          filters={filters}
          years={years}
          onChange={onChange}
        />
      </div>

      <SelectionSummary lang={lang} selection={selection} />

      {comparison && <ComparisonPanel lang={lang} metric={metric} outcome={comparison} />}

      <SeriesStatsPanel lang={lang} metric={metric} points={selection.points} />

      <TimeSeriesChart
        lang={lang}
        title={metricLabel(lang, metric)}
        data={selection.points}
        chartType={chart}
        color={metricSemanticColor(metric, theme)}
        onChartTypeChange={(next: ChartPref) => onChange({ chart: next })}
      />
    </div>
  );
}
