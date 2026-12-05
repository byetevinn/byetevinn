import { HelpTip } from '../../shared/ui/HelpTip.js';
import { useState } from 'react';
import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { useOptionalTheme } from '../../app/providers/AppContext.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import {
  getCoverageBounds,
  ovpToSelection,
  resolvePreset,
  selectionToOvp,
} from '../../shared/data/date-range-presets.js';
import { buildSeries, formatMetricValue } from '../../shared/data/metrics-helpers.js';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';
import { PeriodInProgress } from '../../shared/ui/PeriodInProgress.js';
import { periodAxes, resolveOverviewPeriod } from '../overview/overview-period.js';

interface CodePageProps {
  dataset: PublicDataset;
  lang: Lang;
}

const AUTHORIAL_IDS: readonly MetricId[] = [
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
];

const VOLUME_IDS: readonly MetricId[] = ['rawVolume', 'adjustedVolume', 'excludedVolume'];

export function CodePage({ dataset, lang }: CodePageProps) {
  const theme = useOptionalTheme();
  const [ovp, setOvp] = useState<string>('history');
  const bounds = getCoverageBounds(dataset);
  const defaultSel = resolvePreset('history', bounds);
  const pickerVal = ovpToSelection(ovp, bounds);
  const activePeriod = resolveOverviewPeriod(dataset, ovp);
  const history = activePeriod.row;
  const open = periodAxes(dataset, activePeriod).open;
  const raw = formatMetricValue(lang, 'rawVolume', history?.metrics.rawVolume).raw;
  const excl = formatMetricValue(lang, 'excludedVolume', history?.metrics.excludedVolume).raw;
  const exclPct = raw !== null && raw > 0 && excl !== null ? (excl / raw) * 100 : null;
  const allSeries = buildSeries(dataset, 'adjustedVolume', 'month');
  const series =
    ovp === 'history' || !activePeriod.interval
      ? allSeries
      : allSeries.filter(
          (p) =>
            p.label >= activePeriod.interval!.start.slice(0, 7) &&
            p.label <= activePeriod.interval!.end.slice(0, 7),
        );
  const hasAnyCode = [...AUTHORIAL_IDS, ...VOLUME_IDS].some(
    (id) => history?.metrics[id] && history.metrics[id]?.value !== null,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {tr(lang, 'svg.section.code')} <HelpTip lang={lang} topic="volume" />
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          {exclPct !== null && (
            <span
              className="rounded border px-2.5 py-1 text-xs tabular-nums"
              style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
            >
              {metricLabel(lang, 'excludedVolume')}: {formatNumber(lang, exclPct, 1)}%
            </span>
          )}
          {open && <PeriodInProgress lang={lang} />}
          <DateRangePicker
            lang={lang}
            dataset={dataset}
            value={pickerVal}
            defaultSelection={defaultSel}
            label={tr(lang, 'filter.range')}
            onChange={(next) => setOvp(selectionToOvp(next))}
          />
        </div>
      </div>

      {!hasAnyCode ? (
        <div
          className="rounded-lg border p-6 text-center text-sm"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--border)',
            color: 'var(--text-muted)',
          }}
        >
          {tr(lang, 'status.unavailable')}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AUTHORIAL_IDS.map((id) => (
              <MetricCard
                key={id}
                lang={lang}
                id={id}
                value={history?.metrics[id]}
                sharedOpen={open}
              />
            ))}
          </div>

          <section
            className="space-y-3 rounded-lg border p-4"
            style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
          >
            <p className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
              {tr(lang, 'code.formula')}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {VOLUME_IDS.map((id) => (
                <MetricCard
                  key={id}
                  lang={lang}
                  id={id}
                  value={history?.metrics[id]}
                  sharedOpen={open}
                />
              ))}
            </div>
          </section>
        </>
      )}

      <TimeSeriesChart
        lang={lang}
        title={`${metricLabel(lang, 'adjustedVolume')} (${tr(lang, 'filter.month')})`}
        data={series}
        chartType="bar"
        color={metricSemanticColor('adjustedVolume', theme)}
      />
    </div>
  );
}
