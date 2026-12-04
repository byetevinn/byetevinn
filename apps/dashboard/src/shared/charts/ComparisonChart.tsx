import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Table as TableIcon } from 'lucide-react';
import type { AlignedRow } from '../data/comparison-engine.js';
import type { SeriesPoint } from '../data/metrics-helpers.js';
import { formatNumber, tr, type Lang } from '../i18n/i18n.js';

interface ComparisonChartProps {
  lang: Lang;
  title: string;
  rows: readonly AlignedRow[];
  chartType: 'bar' | 'line';
  color: string;
  labelA: string;
  labelB: string;
}

interface Datum {
  position: string;
  a: number | null;
  b: number | null;
  pa: SeriesPoint | null;
  pb: SeriesPoint | null;
}

const fmt = (lang: Lang, v: number | null): string =>
  v === null ? tr(lang, 'value.unavailable') : formatNumber(lang, v);

const statusText = (lang: Lang, p: SeriesPoint | null): string =>
  p ? `${p.state === 'partial' ? '◐ ' : ''}${tr(lang, `status.${p.metricStatus}`)}` : '';

function tooltipContent(lang: Lang, labelA: string, labelB: string) {
  return function Content({
    active,
    payload,
  }: {
    active?: boolean | undefined;
    payload?: readonly { payload?: Datum }[] | undefined;
  }) {
    const d = active ? payload?.[0]?.payload : undefined;
    if (!d) return null;
    return (
      <div
        className="rounded border px-2.5 py-1.5 text-xs shadow-md"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--text)',
        }}
      >
        <p className="font-semibold">#{d.position}</p>
        <p className="tabular-nums">
          {labelA} · {d.pa?.label ?? '—'}: {fmt(lang, d.a)}
        </p>
        <p className="tabular-nums">
          {labelB} · {d.pb?.label ?? '—'}: {fmt(lang, d.b)}
        </p>
        <p style={{ color: 'var(--text-muted)' }}>
          {[statusText(lang, d.pa), statusText(lang, d.pb)].filter(Boolean).join(' / ')}
        </p>
      </div>
    );
  };
}

function ComparisonTable({ lang, rows }: { lang: Lang; rows: readonly AlignedRow[] }) {
  const delta = (r: AlignedRow): string =>
    r.a?.value != null && r.b?.value != null
      ? formatNumber(lang, r.a.value - r.b.value)
      : tr(lang, 'value.unavailable');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
            <th className="py-2 pr-3">{tr(lang, 'cmp.col.index')}</th>
            <th className="py-2 pr-3">A</th>
            <th className="py-2 pr-3">{tr(lang, 'table.value')} A</th>
            <th className="py-2 pr-3">B</th>
            <th className="py-2 pr-3">{tr(lang, 'table.value')} B</th>
            <th className="py-2 pr-3">{tr(lang, 'cmp.col.delta')}</th>
            <th className="py-2">{tr(lang, 'table.status')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.index} style={{ borderBottom: '1px solid var(--border)' }}>
              <td className="py-1.5 pr-3">{r.index + 1}</td>
              <td className="py-1.5 pr-3">{r.a?.label ?? '—'}</td>
              <td className="py-1.5 pr-3 font-medium">{fmt(lang, r.a?.value ?? null)}</td>
              <td className="py-1.5 pr-3">{r.b?.label ?? '—'}</td>
              <td className="py-1.5 pr-3 font-medium">{fmt(lang, r.b?.value ?? null)}</td>
              <td className="py-1.5 pr-3">{delta(r)}</td>
              <td className="py-1.5" style={{ color: 'var(--text-muted)' }}>
                {[statusText(lang, r.a), statusText(lang, r.b)].filter(Boolean).join(' / ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A/B chart aligned by relative position (day 1 of A against day 1 of B, never by absolute date).
 * A is solid, B is dashed/outlined so the distinction does not rely on colour; gaps stay gaps; a
 * pair of isolated points renders as side-by-side bars.
 */
export function ComparisonChart({
  lang,
  title,
  rows,
  chartType,
  color,
  labelA,
  labelB,
}: ComparisonChartProps) {
  const [showTable, setShowTable] = useState(false);
  const data: Datum[] = rows.map((r) => ({
    position: String(r.index + 1),
    a: r.a?.value ?? null,
    b: r.b?.value ?? null,
    pa: r.a,
    pb: r.b,
  }));
  const asBars = chartType === 'bar' || rows.length < 3;
  const content = tooltipContent(lang, 'A', 'B');
  const legendFormatter = (v: string): string => (v === 'a' ? `A ${labelA}` : `B ${labelB}`);
  return (
    <section
      className="rounded-lg border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={tr(lang, 'cmp.chartLabel')}
      data-testid="comparison-chart"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <button
          type="button"
          onClick={() => setShowTable((v) => !v)}
          aria-pressed={showTable}
          className="ui-control ui-press inline-flex min-h-11 items-center gap-1 rounded border px-2 py-1 text-xs sm:min-h-8"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          <TableIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {tr(lang, showTable ? 'action.chartView' : 'action.tableView')}
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'chart.noData')}
        </p>
      ) : showTable ? (
        <ComparisonTable lang={lang} rows={rows} />
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {asBars ? (
              <BarChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="position" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip cursor={{ fill: 'var(--chart-hover)' }} content={content} />
                <Legend formatter={legendFormatter} />
                <Bar dataKey="a" fill={color} radius={[3, 3, 0, 0]} />
                <Bar
                  dataKey="b"
                  fill={color}
                  fillOpacity={0.35}
                  stroke={color}
                  strokeDasharray="4 2"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            ) : (
              <LineChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="position" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  cursor={{ stroke: 'var(--chart-hover-stroke)', strokeWidth: 1 }}
                  content={content}
                />
                <Legend formatter={legendFormatter} />
                <Line
                  dataKey="a"
                  stroke={color}
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
                <Line
                  dataKey="b"
                  stroke={color}
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  dot={{ r: 3 }}
                  connectNulls={false}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
