import type { ReactNode } from 'react';
import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import {
  useOptionalTheme,
  type ChartPref,
  type GranularityPref,
  type UrlFilterState,
} from '../../app/providers/AppContext.js';
import { ComparisonChart } from '../../shared/charts/ComparisonChart.js';
import { buildComparisonModel } from '../../shared/data/comparison-engine.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, tr } from '../../shared/i18n/i18n.js';
import { granularityOptions } from '../../shared/ui/control-options.js';
import { ListboxSelect } from '../../shared/ui/ListboxSelect.js';
import { MetricSelect } from '../../shared/ui/MetricSelect.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';
import { selectionFor } from '../export/export-utils.js';
import { CompareFields } from './CompareFields.js';
import { ComparisonPanel } from './ComparisonPanel.js';
import { pickComparison } from './pick-comparison.js';
import { Field, RangeFields } from './RangeFields.js';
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

  const outcome = pickComparison(dataset, filters, selection.granularity);
  const comparison = outcome ? buildComparisonModel(dataset, metric, outcome) : null;
  const color = metricSemanticColor(metric, theme);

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
          <MetricSelect
            lang={lang}
            value={metric}
            options={EXPLORER_METRICS}
            onChange={(next) => onChange({ metric: next })}
          />
        </Field>

        <Field label={tr(lang, 'filter.granularity')}>
          <ListboxSelect<GranularityPref>
            value={effectiveGranularity}
            onChange={(next) => onChange({ granularity: next })}
            listLabel={tr(lang, 'filter.granularity')}
            options={granularityOptions(lang, dailyAllowed)}
          />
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

      {comparison && <ComparisonPanel lang={lang} metric={metric} model={comparison} />}

      <SeriesStatsPanel lang={lang} metric={metric} points={selection.points} />

      {comparison && comparison.rows.length > 0 ? (
        <ComparisonChart
          lang={lang}
          title={metricLabel(lang, metric)}
          rows={comparison.rows}
          chartType={chart}
          color={color}
          labelA={comparison.outcome.a.label}
          labelB={comparison.outcome.b.label}
        />
      ) : (
        <TimeSeriesChart
          lang={lang}
          title={metricLabel(lang, metric)}
          data={selection.points}
          chartType={chart}
          color={color}
          onChartTypeChange={(next: ChartPref) => onChange({ chart: next })}
        />
      )}
    </div>
  );
}
