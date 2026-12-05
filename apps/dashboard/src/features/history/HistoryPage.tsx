import { HelpTip } from '../../shared/ui/HelpTip.js';
import { useState } from 'react';
import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import {
  getCoverageBounds,
  ovpToSelection,
  resolvePreset,
  selectionToOvp,
} from '../../shared/data/date-range-presets.js';
import { formatMetricValue } from '../../shared/data/metrics-helpers.js';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';
import { PeriodInProgress } from '../../shared/ui/PeriodInProgress.js';
import { periodAxes, resolveOverviewPeriod } from '../overview/overview-period.js';
import { ActivityCalendar } from './ActivityCalendar.js';
import { RecordsTable } from './RecordsTable.js';

interface HistoryPageProps {
  dataset: PublicDataset;
  lang: Lang;
}

const CONSISTENCY_PRIMARY: readonly MetricId[] = ['activeDays', 'longestStreak'];
const CONSISTENCY_CADENCE: readonly MetricId[] = [
  'avgCommitsPerActiveDay',
  'avgPrsPerWeek',
  'currentStreak',
];

const DELIVERY_THROUGHPUT: readonly MetricId[] = ['prsCreated', 'prsMergedAuthored', 'mergeRate'];
const DELIVERY_LATENCY: readonly MetricId[] = [
  'medianPrCycleSeconds',
  'medianIssueResolutionSeconds',
];

export function HistoryPage({ dataset, lang }: HistoryPageProps) {
  const [ovp, setOvp] = useState<string>('history');
  const bounds = getCoverageBounds(dataset);
  const defaultSel = resolvePreset('history', bounds);
  const pickerVal = ovpToSelection(ovp, bounds);
  const activePeriod = resolveOverviewPeriod(dataset, ovp);
  const history = activePeriod.row;
  const open = periodAxes(dataset, activePeriod).open;
  const years = dataset.periods
    .filter((p) => {
      if (p.period.granularity !== 'year') return false;
      if (ovp === 'history' || !activePeriod.interval) return true;
      const yStart = `${p.period.year}-01-01`;
      const yEnd = `${p.period.year}-12-31`;
      // Only whole years inside the period: a partially covered year is never shown as if it matched.
      return yStart >= activePeriod.interval.start && yEnd <= activePeriod.interval.end;
    })
    .sort((a, b) =>
      a.period.granularity === 'year' && b.period.granularity === 'year'
        ? b.period.year - a.period.year
        : 0,
    );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.activity')}</h2>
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
      <section className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {CONSISTENCY_PRIMARY.map((id) => (
            <MetricCard
              key={id}
              lang={lang}
              id={id}
              value={history?.metrics[id]}
              sharedOpen={open}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {CONSISTENCY_CADENCE.map((id) => (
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

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.delivery')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {DELIVERY_THROUGHPUT.map((id) => (
            <MetricCard
              key={id}
              lang={lang}
              id={id}
              value={history?.metrics[id]}
              sharedOpen={open}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {DELIVERY_LATENCY.map((id) => (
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

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.yearly')}</h2>
        <div
          className="overflow-x-auto rounded-lg border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          {years.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {tr(lang, 'chart.noData')}
            </p>
          ) : (
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  <th className="py-2 pr-4">{tr(lang, 'filter.year')}</th>
                  <th className="py-2 pr-4">{metricLabel(lang, 'commitsObserved')}</th>
                  <th className="py-2 pr-4">{metricLabel(lang, 'prsCreated')}</th>
                  <th className="py-2 pr-4">{metricLabel(lang, 'prsMergedAuthored')}</th>
                  <th className="py-2">{metricLabel(lang, 'adjustedVolume')}</th>
                </tr>
              </thead>
              <tbody>
                {years.map((yp) => {
                  const yr = yp.period.granularity === 'year' ? yp.period.year : '';
                  return (
                    <tr key={String(yr)} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td className="py-2 pr-4 font-medium">
                        {yr} {yp.state === 'partial' ? '◐' : ''}
                      </td>
                      <td className="py-2 pr-4">
                        {
                          formatMetricValue(lang, 'commitsObserved', yp.metrics.commitsObserved)
                            .text
                        }
                      </td>
                      <td className="py-2 pr-4">
                        {formatMetricValue(lang, 'prsCreated', yp.metrics.prsCreated).text}
                      </td>
                      <td className="py-2 pr-4">
                        {
                          formatMetricValue(lang, 'prsMergedAuthored', yp.metrics.prsMergedAuthored)
                            .text
                        }
                      </td>
                      <td className="py-2">
                        {formatMetricValue(lang, 'adjustedVolume', yp.metrics.adjustedVolume).text}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">
            {tr(lang, 'records.title')} <HelpTip lang={lang} topic="streak" />
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {tr(lang, 'records.collectedHistory')}
          </p>
        </div>
        <div
          className="overflow-x-auto rounded-lg border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          <RecordsTable records={dataset.records} lang={lang} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'hist.calendar')}</h2>
        <ActivityCalendar dataset={dataset} lang={lang} interval={activePeriod.interval} />
      </section>
    </div>
  );
}
