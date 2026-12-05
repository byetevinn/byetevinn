import type { PublicDataset } from '@byetevinn/contracts';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { StateBanner } from '../../shared/ui/StateBanner.js';
import { calendarDays, type DayKind } from './calendar-state.js';

const STYLE: Record<DayKind, { bg: string; mark: string }> = {
  active: { bg: 'var(--accent)', mark: '●' },
  'none-observed': { bg: 'var(--surface)', mark: '○' },
  partial: { bg: 'var(--surface)', mark: '◐' },
  'no-coverage': { bg: 'var(--border)', mark: '∅' },
  unavailable: { bg: 'var(--border)', mark: '?' },
  suppressed: { bg: 'var(--warning)', mark: '•' },
  future: { bg: 'var(--bg)', mark: '–' },
};
const KINDS = Object.keys(STYLE) as DayKind[];

/** Each state has its own glyph and label, so colour is never the only signal. */
export function ActivityCalendar({
  dataset,
  lang,
  interval,
}: {
  dataset: PublicDataset;
  lang: Lang;
  /** Civil interval of the local filter; omitted = every published day. */
  interval?: { start: string; end: string } | null;
}) {
  if (dataset.granularity.day !== 'available') return <StateBanner lang={lang} kind="info" />;
  const all = calendarDays(dataset);
  const basis = all.basis;
  const days = interval
    ? all.days.filter((d) => d.date >= interval.start && d.date <= interval.end)
    : all.days;
  return (
    <div className="space-y-2">
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        {tr(lang, basis === 'activeDays' ? 'cal.basis.activeDays' : 'cal.basis.commits')}
      </p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label={tr(lang, 'cal.legend')}>
        {KINDS.map((k) => (
          <li key={k} className="inline-flex items-center gap-1">
            <span aria-hidden="true">{STYLE[k].mark}</span>
            {tr(lang, `cal.kind.${k}`)}
          </li>
        ))}
      </ul>
      <ul className="flex flex-wrap gap-1.5" aria-label={tr(lang, 'hist.calendar')}>
        {days.map((d) => (
          <li
            key={d.date}
            tabIndex={0}
            aria-label={`${d.date}: ${tr(lang, `cal.kind.${d.kind}`)}${d.value ? ` (${d.value})` : ''}`}
            title={`${d.date}: ${tr(lang, `cal.kind.${d.kind}`)}`}
            className="flex h-5 w-5 items-center justify-center rounded-sm border text-[10px] focus-visible:outline focus-visible:outline-2"
            style={{ backgroundColor: STYLE[d.kind].bg, borderColor: 'var(--border)' }}
          >
            <span aria-hidden="true">{STYLE[d.kind].mark}</span>
          </li>
        ))}
      </ul>
      <details>
        <summary className="cursor-pointer text-xs">{tr(lang, 'cal.tableAlt')}</summary>
        <table className="mt-2 text-xs tabular-nums">
          <thead>
            <tr>
              <th className="pr-4 text-left">{tr(lang, 'hist.when')}</th>
              <th className="text-left">{tr(lang, 'hist.state')}</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d.date}>
                <td className="pr-4">{d.date}</td>
                <td>{tr(lang, `cal.kind.${d.kind}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
