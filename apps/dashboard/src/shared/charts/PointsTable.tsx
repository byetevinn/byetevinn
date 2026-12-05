import type { SeriesPoint } from '../data/metrics-helpers.js';
import { formatNumber, tr, type Lang } from '../i18n/i18n.js';

interface Props {
  lang: Lang;
  data: readonly SeriesPoint[];
  secondaryData?: readonly SeriesPoint[] | undefined;
  primaryLabel?: string | undefined;
  secondaryLabel?: string | undefined;
}

const val = (lang: Lang, v: number | null | undefined): string =>
  v == null ? tr(lang, 'value.unavailable') : formatNumber(lang, v);

/** The values, dates and states a single-series chart draws (plus its secondary series), as a table. */
export function PointsTable({ lang, data, secondaryData, primaryLabel, secondaryLabel }: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
            <th className="py-2 pr-4">{tr(lang, 'table.period')}</th>
            <th className="py-2 pr-4">{primaryLabel ?? tr(lang, 'table.value')}</th>
            {secondaryData && <th className="py-2 pr-4">{secondaryLabel}</th>}
            <th className="py-2">{tr(lang, 'table.status')}</th>
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.key} style={{ borderBottom: '1px solid var(--border)' }}>
              <td className="py-1.5 pr-4">{row.label}</td>
              <td className="py-1.5 pr-4 font-medium">{val(lang, row.value)}</td>
              {secondaryData && (
                <td className="py-1.5 pr-4 font-medium">
                  {val(lang, secondaryData.find((s) => s.label === row.label)?.value)}
                </td>
              )}
              <td className="py-1.5" style={{ color: 'var(--text-muted)' }}>
                {row.state === 'partial' ? '◐ ' : ''}
                {tr(lang, `status.${row.metricStatus}`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
