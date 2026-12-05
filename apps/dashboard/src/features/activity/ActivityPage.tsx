import type { ReactNode } from 'react';
import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import {
  useOptionalTheme,
  type GranularityPref,
  type UrlFilterState,
} from '../../app/providers/AppContext.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { ChartTypeToggle } from '../../shared/charts/ChartTypeToggle.js';
import { SeriesModeControl } from './SeriesModeControl.js';
import { buildMultiComparison, buildSelectionSeries } from './multi-comparison.js';
import { EmptyMetrics } from './EmptyMetrics.js';
import { SelectionSection } from './SelectionSection.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, tr } from '../../shared/i18n/i18n.js';
import { granularityOptions } from '../../shared/ui/control-options.js';
import { ListboxSelect } from '../../shared/ui/ListboxSelect.js';
import { MetricMultiSelect } from '../../shared/ui/MetricMultiSelect.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';
import { selectionFor } from '../export/export-utils.js';
import { CompareFields } from './CompareFields.js';
import { ComparisonSection } from './ComparisonSection.js';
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

  const empty = filters.noMetric;
  const multi = empty ? null : buildMultiComparison(dataset, filters, selection.granularity);
  const selection2 = empty || multi ? null : buildSelectionSeries(dataset, filters);
  const selected: MetricId[] = empty
    ? []
    : filters.metrics.length >= 2
      ? filters.metrics
      : [metric];
  const onSelect = (next: MetricId[]): void =>
    onChange(
      next.length === 0
        ? { noMetric: true, metrics: [] }
        : { noMetric: false, metric: next[0]!, metrics: next.length >= 2 ? next : [] },
    );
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
        <Field label={tr(lang, 'filter.metric')} help={<HelpTip lang={lang} topic="metrics" />}>
          <MetricMultiSelect
            lang={lang}
            options={EXPLORER_METRICS}
            selected={selected}
            onChange={onSelect}
            triggerId="activity-metric-trigger"
          />
        </Field>

        <Field
          label={tr(lang, 'filter.granularity')}
          help={<HelpTip lang={lang} topic="granularity" />}
        >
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

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div
          role="group"
          aria-label={tr(lang, 'chart.typeLabel')}
          className="inline-flex gap-1"
          data-testid="chart-type"
        >
          <ChartTypeToggle
            lang={lang}
            value={chart}
            onChange={(next) => onChange({ chart: next })}
          />
        </div>
        <SeriesModeControl
          lang={lang}
          selectedCount={selected.length}
          mode={filters.cmode}
          onMode={(next) => onChange({ cmode: next })}
        />
      </div>

      {empty ? (
        <EmptyMetrics lang={lang} />
      ) : (
        <>
          <SelectionSummary lang={lang} selection={selection} />

          {!multi && !selection2 && (
            <SeriesStatsPanel lang={lang} metric={metric} points={selection.points} />
          )}

          {multi ? (
            <ComparisonSection lang={lang} multi={multi} chart={chart} theme={theme} />
          ) : selection2 ? (
            <SelectionSection
              lang={lang}
              groups={selection2.groups}
              mode={selection2.mode}
              unavailable={selection2.unavailable}
              chart={chart}
              theme={theme}
            />
          ) : (
            <TimeSeriesChart
              lang={lang}
              title={metricLabel(lang, metric)}
              data={selection.points}
              chartType={chart}
              color={color}
            />
          )}
        </>
      )}
    </div>
  );
}
