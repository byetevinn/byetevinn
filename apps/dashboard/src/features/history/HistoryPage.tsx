import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { findPeriod, formatMetricValue } from '../../shared/data/metrics-helpers.js';
import { formatNumber, metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { MetricCard } from '../../shared/ui/MetricCard.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';

interface HistoryPageProps {
  dataset: PublicDataset;
  lang: Lang;
}

const CONSISTENCY_IDS: readonly MetricId[] = [
  'activeDays',
  'avgCommitsPerActiveDay',
  'avgPrsPerWeek',
  'currentStreak',
  'longestStreak',
];

const DELIVERY_IDS: readonly MetricId[] = [
  'prsCreated',
  'prsMergedAuthored',
  'mergeRate',
  'medianPrCycleSeconds',
  'medianIssueResolutionSeconds',
];

export function HistoryPage({ dataset, lang }: HistoryPageProps) {
  const history = findPeriod(dataset, (p) => p.granularity === 'history');
  const years = dataset.periods
    .filter((p) => p.period.granularity === 'year')
    .sort((a, b) =>
      a.period.granularity === 'year' && b.period.granularity === 'year'
        ? b.period.year - a.period.year
        : 0,
    );
  const days = dataset.periods
    .filter((p) => p.period.granularity === 'day')
    .sort((a, b) =>
      a.period.granularity === 'day' && b.period.granularity === 'day'
        ? a.period.date.localeCompare(b.period.date)
        : 0,
    );

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.activity')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {CONSISTENCY_IDS.map((id) => (
            <MetricCard key={id} lang={lang} id={id} value={history?.metrics[id]} />
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{tr(lang, 'svg.section.delivery')}</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {DELIVERY_IDS.map((id) => (
            <MetricCard key={id} lang={lang} id={id} value={history?.metrics[id]} />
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
          <h2 className="text-lg font-semibold">{tr(lang, 'records.title')}</h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {tr(lang, 'records.collectedHistory')}
          </p>
        </div>
        <div
          className="overflow-x-auto rounded-lg border p-4"
          style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
        >
          {dataset.records.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              {tr(lang, 'chart.noData')}
            </p>
          ) : (
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                  <th className="py-2 pr-4">Scope</th>
                  <th className="py-2 pr-4">{tr(lang, 'filter.metric')}</th>
                  <th className="py-2 pr-4">{tr(lang, 'filter.granularity')}</th>
                  <th className="py-2 pr-4">Value</th>
                  <th className="py-2">When</th>
                </tr>
              </thead>
              <tbody>
                {dataset.records.map((r, i) => (
                  <tr key={`${r.metric}-${i}`} style={{ borderBottom: '1px solid var(--border)' }}>
                    <td className="py-2 pr-4">
                      {r.window.kind === 'year' ? r.window.year : tr(lang, 'filter.history')}
                    </td>
                    <td className="py-2 pr-4">{metricLabel(lang, r.metric)}</td>
                    <td className="py-2 pr-4">{r.granularity}</td>
                    <td className="py-2 pr-4 font-semibold">
                      {r.status === 'suppressed'
                        ? '•••'
                        : r.value === null
                          ? 'n/a'
                          : `${r.status === 'incomplete' ? '≥ ' : ''}${formatNumber(lang, r.value)}`}
                    </td>
                    <td className="py-2">
                      {r.periods[0] ?? '—'}
                      {r.tieCount > 1 ? ` (+${r.tieCount - 1} ${tr(lang, 'records.ties')})` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Calendar</h2>
        {dataset.granularity.day !== 'available' ? (
          <StateBanner lang={lang} kind="info" />
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {days.map((day) => {
              const dt = day.period.granularity === 'day' ? day.period.date : '';
              const c = day.metrics.commitsObserved;
              const status = c?.status ?? 'unavailable';
              const val =
                (status === 'observed' || status === 'zero' || status === 'partial') &&
                c?.value !== null &&
                c?.value !== undefined
                  ? c.value
                  : 0;
              const bg =
                day.state === 'future'
                  ? 'var(--bg)'
                  : status === 'suppressed'
                    ? 'var(--warning)'
                    : status === 'unavailable'
                      ? 'var(--border)'
                      : val > 0
                        ? 'var(--accent)'
                        : 'var(--surface)';
              return (
                <div
                  key={dt}
                  title={`${dt}: ${status}${val > 0 ? ` (${val})` : ''}`}
                  className="h-4 w-4 rounded-sm border"
                  style={{ backgroundColor: bg, borderColor: 'var(--border)' }}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
