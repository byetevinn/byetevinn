import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { ArrowRight } from 'lucide-react';
import { useOptionalTheme, type AreaId } from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { buildSeries } from '../../shared/data/metrics-helpers.js';
import { formatDate, formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { describeSync } from '../../shared/data/sync-info.js';
import {
  getCoverageBounds,
  ovpToSelection,
  resolvePreset,
  selectionToOvp,
} from '../../shared/data/date-range-presets.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';
import {
  DEFAULT_OVERVIEW_PERIOD,
  kpiComparison,
  resolveOverviewPeriod,
} from './overview-period.js';

interface OverviewPageProps {
  dataset: PublicDataset;
  lang: Lang;
  onNavigate: (area: AreaId) => void;
  /** Selected period (`30d` default, `365d`, `year:YYYY`, `month:YYYY-MM`) and its change handler. */
  period?: string;
  onPeriodChange?: (period: string) => void;
}

const PRIMARY_KPIS: readonly MetricId[] = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
];

const SECONDARY_KPIS: readonly MetricId[] = [
  'issuesCreated',
  'issuesClosedAuthored',
  'reviewsSubmitted',
  'activeDays',
];

export function OverviewPage({
  dataset,
  lang,
  onNavigate,
  period = DEFAULT_OVERVIEW_PERIOD,
  onPeriodChange,
}: OverviewPageProps) {
  const theme = useOptionalTheme();
  const selected = resolveOverviewPeriod(dataset, period);
  const rolling = selected.row;
  const bounds = getCoverageBounds(dataset);
  const defaultSel = resolvePreset('30d', bounds);
  const pickerVal = ovpToSelection(period, bounds);
  const prSeries = buildSeries(dataset, 'prsMergedAuthored', 'month');
  const prCreatedSeries = buildSeries(dataset, 'prsCreated', 'month');
  const window = selected.interval;
  const commitSeries = buildSeries(dataset, 'commitsObserved', 'month');
  const codeSeries = buildSeries(dataset, 'adjustedVolume', 'month');
  const sync = describeSync(dataset.sync);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{tr(lang, 'svg.overview')}</h2>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            <p>{tr(lang, `sync.${sync.state}`)}</p>
            {sync.lines.map((l) => (
              <p key={l.labelKey}>{`${tr(lang, l.labelKey)}: ${formatDate(lang, l.at)}`}</p>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['activity', 'history', 'code'] as const).map((area) => (
            <button
              key={area}
              type="button"
              onClick={() => onNavigate(area)}
              className="ui-control ui-press inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium"
              style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
            >
              {tr(lang, `nav.${area}`)}
              <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      <div
        className="space-y-1 rounded-lg border px-4 py-2 text-xs"
        style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        role="status"
      >
        <p>
          <strong>{tr(lang, 'ov.period')}:</strong>{' '}
          {window ? `${window.start} → ${window.end}` : tr(lang, 'ov.noPeriod')}
        </p>
        {onPeriodChange && (
          <div className="flex flex-wrap items-center gap-2">
            <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'ov.choose')}</span>
            <DateRangePicker
              lang={lang}
              dataset={dataset}
              value={pickerVal}
              defaultSelection={defaultSel}
              label={tr(lang, 'ov.choose')}
              onChange={(next) => onPeriodChange(selectionToOvp(next))}
            />
          </div>
        )}
        <p>
          <strong>{tr(lang, 'ov.coverage')}:</strong>{' '}
          {dataset.coverage
            .map(
              (c) => `${tr(lang, `cov.source.${c.source}`)}: ${tr(lang, `cov.status.${c.status}`)}`,
            )
            .join(' · ')}
        </p>
      </div>

      <section className="space-y-3" aria-label={tr(lang, 'ov.primaryKpis')}>
        <h3
          className="text-xs font-semibold uppercase tracking-wide"
          style={{ color: 'var(--text-muted)' }}
        >
          {tr(lang, 'ov.primaryKpis')} <HelpTip lang={lang} topic="metrics" />
        </h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PRIMARY_KPIS.map((id) => (
            <MetricCard
              key={id}
              lang={lang}
              id={id}
              value={rolling?.metrics[id]}
              subtitle={subtitleOf(lang, rolling?.state, kpiComparison(dataset, id, selected))}
            />
          ))}
        </div>
      </section>

      <section className="space-y-2" aria-label={tr(lang, 'ov.secondaryKpis')}>
        <h3
          className="text-xs font-semibold uppercase tracking-wide"
          style={{ color: 'var(--text-muted)' }}
        >
          {tr(lang, 'ov.secondaryKpis')}
        </h3>
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {SECONDARY_KPIS.map((id) => (
            <MetricCard
              key={id}
              lang={lang}
              id={id}
              value={rolling?.metrics[id]}
              subtitle={subtitleOf(lang, rolling?.state, kpiComparison(dataset, id, selected))}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-label={tr(lang, 'ov.historyCharts')}>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'ov.historyCharts')}
        </h3>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <TimeSeriesChart
              lang={lang}
              title={tr(lang, 'ov.prsGrouped')}
              data={prCreatedSeries}
              secondaryData={prSeries}
              primaryLabel={metricLabel(lang, 'prsCreated')}
              secondaryLabel={metricLabel(lang, 'prsMergedAuthored')}
              chartType="bar"
              color={metricSemanticColor('prsCreated', theme)}
              secondaryColor={metricSemanticColor('prsMergedAuthored', theme)}
            />
          </div>
          <TimeSeriesChart
            lang={lang}
            title={`${metricLabel(lang, 'commitsObserved')} (${tr(lang, 'filter.month')})`}
            data={commitSeries}
            chartType="line"
            color={metricSemanticColor('commitsObserved', theme)}
          />
          <TimeSeriesChart
            lang={lang}
            title={`${metricLabel(lang, 'adjustedVolume')} (${tr(lang, 'filter.month')})`}
            data={codeSeries}
            chartType="bar"
            color={metricSemanticColor('adjustedVolume', theme)}
          />
        </div>
      </section>
    </div>
  );
}

type Cmp = ReturnType<typeof kpiComparison>;

/** Period state, plus the comparison with the previous calendar period (or why there is none). */
function subtitleOf(lang: Lang, state: string | undefined, cmp: Cmp): string | undefined {
  const parts: string[] = [];
  if (state === 'partial') parts.push(tr(lang, 'status.partial'));
  if (state === 'future') parts.push(tr(lang, 'status.future'));
  if (cmp) {
    parts.push(
      cmp.comparable && cmp.delta !== null
        ? `Δ ${cmp.delta >= 0 ? '+' : ''}${formatNumber(lang, cmp.delta)}${
            cmp.ratioPercent !== null
              ? ` (${cmp.ratioPercent >= 0 ? '+' : ''}${formatNumber(lang, cmp.ratioPercent, 1)}%)`
              : ''
          }`
        : tr(lang, `cmp.reason.${cmp.reason ?? 'unavailable'}`),
    );
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}
