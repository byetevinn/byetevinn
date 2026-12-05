import type { ChartSeries } from './chart-series.js';
import { tr, type Lang } from '../i18n/i18n.js';

interface SeriesLegendProps {
  lang: Lang;
  series: readonly ChartSeries[];
  /** `ab`: every series has a solid A and a dashed B entry; `single`: one entry per series. */
  mode: 'ab' | 'single';
  labelA: string;
  labelB: string;
  hidden: ReadonlySet<string>;
  onToggle: (key: string) => void;
}

/**
 * Accessible legend: each entry is a toggle button (click, Enter or Space) that hides or shows the
 * series TEMPORARILY. It never changes the metric selection, the URL or the export. A is drawn solid
 * and B dashed, so the distinction does not rely on colour; a series without data says so.
 */
export function SeriesLegend({
  lang,
  series,
  mode,
  labelA,
  labelB,
  hidden,
  onToggle,
}: SeriesLegendProps) {
  const sides = mode === 'ab' ? (['a', 'b'] as const) : (['a'] as const);
  return (
    <ul
      className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs"
      aria-label={tr(lang, 'legend.label')}
    >
      {series.flatMap((s, i) =>
        sides.map((side) => {
          const key = `${side}${i}`;
          const off = hidden.has(key);
          const name =
            mode === 'ab'
              ? `${series.length > 1 ? `${s.label} · ` : ''}${side === 'a' ? `A ${labelA}` : `B ${labelB}`}`
              : s.label;
          return (
            <li key={key}>
              <button
                type="button"
                aria-pressed={!off}
                title={tr(lang, off ? 'legend.show' : 'legend.hide')}
                onClick={() => onToggle(key)}
                data-legend={key}
                className="ui-control inline-flex min-h-11 items-center gap-1.5 rounded px-1.5 sm:min-h-8"
                style={{ color: off ? 'var(--text-muted)' : 'var(--text)' }}
              >
                <svg width="22" height="8" aria-hidden="true">
                  <line
                    x1="1"
                    x2="21"
                    y1="4"
                    y2="4"
                    stroke={s.color}
                    strokeWidth={side === 'a' ? 3 : 2}
                    strokeDasharray={side === 'a' ? undefined : '4 3'}
                    opacity={off ? 0.35 : 1}
                  />
                </svg>
                <span style={{ textDecoration: off ? 'line-through' : 'none' }}>{name}</span>
                {s.noData && (
                  <span style={{ color: 'var(--text-muted)' }}>
                    ({tr(lang, 'value.unavailable')})
                  </span>
                )}
              </button>
            </li>
          );
        }),
      )}
    </ul>
  );
}
