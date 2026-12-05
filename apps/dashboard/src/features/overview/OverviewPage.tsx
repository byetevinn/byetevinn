import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { ArrowRight } from 'lucide-react';
import { useOptionalTheme, type AreaId } from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { periodSeries } from '../../shared/data/period-series.js';
import { PeriodChartScope } from '../../shared/charts/PeriodChartScope.js';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import {
  getCoverageBounds,
  ovpToSelection,
  resolvePreset,
} from '../../shared/data/date-range-presets.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';
import {
  DEFAULT_OVERVIEW_PERIOD,
  kpiComparison,
  periodAxes,
  resolveOverviewPeriod,
} from './overview-period.js';
import { PeriodScope } from './PeriodScope.js';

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
  // One local period governs the cards and every chart: same civil interval, one granularity rule.
  const series = (id: MetricId) => periodSeries(dataset, id, selected.interval, period);
  const prMerged = series('prsMergedAuthored');
  const prCreated = series('prsCreated');
  const commits = series('commitsObserved');
  const code = series('adjustedVolume');
  const gran = tr(lang, `pg.${commits.granularity}`);
  const axes = periodAxes(dataset, selected);
  const cmps = new Map(ALL_KPIS.map((id) => [id, kpiComparison(dataset, id, selected)] as const));
  const commonNote = commonReason(lang, [...cmps.values()]);
  const subtitle = (id: MetricId): string | undefined =>
    subtitleOf(lang, cmps.get(id) ?? null, commonNote !== null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{tr(lang, 'svg.overview')}</h2>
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

      <PeriodScope
        lang={lang}
        dataset={dataset}
        selected={selected}
        pickerVal={pickerVal}
        defaultSel={defaultSel}
        onPeriodChange={onPeriodChange}
        commonNote={commonNote}
      />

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
              subtitle={subtitle(id)}
              sharedOpen={axes.open}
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
              subtitle={subtitle(id)}
              sharedOpen={axes.open}
            />
          ))}
        </div>
      </section>

      <section className="space-y-3" aria-label={tr(lang, 'ov.historyCharts')}>
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'ov.historyCharts')}
        </h3>
        <PeriodChartScope lang={lang} series={commits} />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <TimeSeriesChart
              lang={lang}
              title={`${tr(lang, 'ov.prsGrouped')} (${gran})`}
              data={prCreated.points}
              secondaryData={prMerged.points}
              primaryLabel={metricLabel(lang, 'prsCreated')}
              secondaryLabel={metricLabel(lang, 'prsMergedAuthored')}
              chartType="bar"
              color={metricSemanticColor('prsCreated', theme)}
              secondaryColor={metricSemanticColor('prsMergedAuthored', theme)}
            />
          </div>
          <TimeSeriesChart
            lang={lang}
            title={`${metricLabel(lang, 'commitsObserved')} (${gran})`}
            data={commits.points}
            chartType="line"
            color={metricSemanticColor('commitsObserved', theme)}
          />
          <TimeSeriesChart
            lang={lang}
            title={`${metricLabel(lang, 'adjustedVolume')} (${gran})`}
            data={code.points}
            chartType="bar"
            color={metricSemanticColor('adjustedVolume', theme)}
          />
        </div>
      </section>
    </div>
  );
}

const ALL_KPIS: readonly MetricId[] = [...PRIMARY_KPIS, ...SECONDARY_KPIS];

type Cmp = ReturnType<typeof kpiComparison>;

/** One shared reason when no card can be compared for the same cause (said once, not per card). */
function commonReason(lang: Lang, cmps: readonly Cmp[]): string | null {
  const reasons = new Set(
    cmps.map((c) => (c && !c.comparable ? (c.reason ?? 'unavailable') : null)),
  );
  const [only] = [...reasons];
  return reasons.size === 1 && only ? tr(lang, `cmp.reason.${only}`) : null;
}

/** Comparison with the previous calendar period (or why there is none, unless said once for all). */
function subtitleOf(lang: Lang, cmp: Cmp, hoisted: boolean): string | undefined {
  if (!cmp) return undefined;
  if (cmp.comparable && cmp.delta !== null)
    return `Δ ${cmp.delta >= 0 ? '+' : ''}${formatNumber(lang, cmp.delta)}${
      cmp.ratioPercent !== null
        ? ` (${cmp.ratioPercent >= 0 ? '+' : ''}${formatNumber(lang, cmp.ratioPercent, 1)}%)`
        : ''
    }`;
  return hoisted ? undefined : tr(lang, `cmp.reason.${cmp.reason ?? 'unavailable'}`);
}
