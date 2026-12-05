import type { AlignedRow } from '../data/comparison-engine.js';
import type { SeriesPoint } from '../data/metrics-helpers.js';
import { formatNumber, tr, type Lang } from '../i18n/i18n.js';
import type { ChartSeries } from './chart-series.js';

export const fmtValue = (lang: Lang, v: number | null | undefined): string =>
  v == null ? tr(lang, 'value.unavailable') : formatNumber(lang, v);

export const statusText = (lang: Lang, p: SeriesPoint | null): string =>
  p ? `${p.state === 'partial' ? '◐ ' : ''}${tr(lang, `status.${p.metricStatus}`)}` : '';

/** The very same rows the chart draws, as a table (A/B with delta, or single-series with a date column). */
export function ComparisonTable({
  lang,
  series,
  mode,
}: {
  lang: Lang;
  series: readonly ChartSeries[];
  mode: 'ab' | 'single';
}) {
  const ab = mode === 'ab';
  const delta = (r: AlignedRow): string =>
    r.a?.value != null && r.b?.value != null
      ? formatNumber(lang, r.a.value - r.b.value)
      : tr(lang, 'value.unavailable');
  const th = 'py-2 pr-3';
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
            {series.length > 1 && <th className={th}>{tr(lang, 'filter.metric')}</th>}
            {ab ? (
              <>
                <th className={th}>{tr(lang, 'cmp.col.index')}</th>
                <th className={th}>A</th>
                <th className={th}>{tr(lang, 'table.value')} A</th>
                <th className={th}>B</th>
                <th className={th}>{tr(lang, 'table.value')} B</th>
                <th className={th}>{tr(lang, 'cmp.col.delta')}</th>
              </>
            ) : (
              <>
                <th className={th}>{tr(lang, 'table.period')}</th>
                <th className={th}>{tr(lang, 'table.value')}</th>
              </>
            )}
            <th className="py-2">{tr(lang, 'table.status')}</th>
          </tr>
        </thead>
        <tbody>
          {series.flatMap((s) =>
            s.rows.map((r) => (
              <tr key={`${s.id}-${r.index}`} style={{ borderBottom: '1px solid var(--border)' }}>
                {series.length > 1 && <td className="py-1.5 pr-3">{s.label}</td>}
                {ab ? (
                  <>
                    <td className="py-1.5 pr-3">{r.index + 1}</td>
                    <td className="py-1.5 pr-3">{r.a?.label ?? '—'}</td>
                    <td className="py-1.5 pr-3 font-medium">{fmtValue(lang, r.a?.value)}</td>
                    <td className="py-1.5 pr-3">{r.b?.label ?? '—'}</td>
                    <td className="py-1.5 pr-3 font-medium">{fmtValue(lang, r.b?.value)}</td>
                    <td className="py-1.5 pr-3">{delta(r)}</td>
                  </>
                ) : (
                  <>
                    <td className="py-1.5 pr-3">{r.a?.label ?? '—'}</td>
                    <td className="py-1.5 pr-3 font-medium">{fmtValue(lang, r.a?.value)}</td>
                  </>
                )}
                <td className="py-1.5" style={{ color: 'var(--text-muted)' }}>
                  {(ab ? [statusText(lang, r.a), statusText(lang, r.b)] : [statusText(lang, r.a)])
                    .filter(Boolean)
                    .join(' / ')}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}
