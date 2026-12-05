import { useId, useState, type ReactNode } from 'react';
import { tr, type Lang } from '../i18n/i18n.js';

interface Props {
  lang: Lang;
  /** Short spoken description of the chart: what it shows, how many points, which range. */
  summary: string;
  /** The equivalent table. Rendered only on demand, so long series never put a hidden table in the DOM. */
  children: ReactNode;
}

/**
 * Accessible tabular alternative to a chart WITHOUT a visual toggle. The chart is the main view; this
 * adds a spoken summary and a keyboard/screen-reader action ("Chart data (table)") that appears
 * visually on focus (keyboard) and, on touch-only devices (`pointer: coarse`), as a small discreet
 * disclosure so sighted touch users can reach it too; and opens the same values, dates and states as a table under the chart.
 */
export function ChartDataAccess({ lang, summary, children }: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <p id={`${id}-summary`} className="sr-only">
        {summary}
      </p>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${id}-table`}
        aria-describedby={`${id}-summary`}
        onClick={() => setOpen((v) => !v)}
        className="ui-control sr-only mt-2 text-xs focus:not-sr-only focus:rounded focus:border focus:px-2 focus:py-1 focus:inline-flex focus:min-h-11 focus:items-center sm:focus:min-h-8 [@media(pointer:coarse)]:not-sr-only [@media(pointer:coarse)]:inline-flex [@media(pointer:coarse)]:min-h-11 [@media(pointer:coarse)]:items-center [@media(pointer:coarse)]:rounded [@media(pointer:coarse)]:border [@media(pointer:coarse)]:px-3"
        style={{
          borderColor: 'var(--border)',
          color: 'var(--text)',
          backgroundColor: 'var(--surface)',
        }}
      >
        {tr(lang, open ? 'chart.dataHide' : 'chart.dataShow')}
      </button>
      {open && (
        <div id={`${id}-table`} className="mt-3" data-testid="chart-data-table">
          {children}
        </div>
      )}
    </>
  );
}

/** "12 points, 2026-01-01 – 2026-01-12" in the interface language. */
export function chartSummary(
  lang: Lang,
  count: number,
  first: string | undefined,
  last: string | undefined,
): string {
  return count === 0
    ? tr(lang, 'chart.noData')
    : `${count} ${tr(lang, 'chart.points')}${first && last ? `, ${first} – ${last}` : ''}. ${tr(lang, 'chart.dataHint')}`;
}
