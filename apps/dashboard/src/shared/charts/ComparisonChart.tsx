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

/** One drawn series: A is solid, B dashed/translucent, both in the metric's semantic color. */
export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  rows: readonly AlignedRow[];
}

interface ComparisonChartProps {
  lang: Lang;
  title: string;
  series: readonly ChartSeries[];
  chartType: 'bar' | 'line';
  labelA: string;
  labelB: string;
}

type Datum = { position: string } & Record<string, unknown>;
const pointAt = (d: Datum, key: string): SeriesPoint | null =>
  (d[key] as SeriesPoint | null | undefined) ?? null;

const fmt = (lang: Lang, v: number | null | undefined): string =>
  v == null ? tr(lang, 'value.unavailable') : formatNumber(lang, v);

const statusText = (lang: Lang, p: SeriesPoint | null): string =>
  p ? `${p.state === 'partial' ? '◐ ' : ''}${tr(lang, `status.${p.metricStatus}`)}` : '';

/** Flat recharts rows: `a<i>/b<i>` hold values, `pa<i>/pb<i>` keep the full points (real dates, status). */
function toData(series: readonly ChartSeries[]): Datum[] {
  const max = Math.max(0, ...series.map((s) => s.rows.length));
  return Array.from({ length: max }, (_, index) => {
    const d: Datum = { position: String(index + 1) };
    series.forEach((s, i) => {
      const r = s.rows[index];
      d[`a${i}`] = r?.a?.value ?? null;
      d[`b${i}`] = r?.b?.value ?? null;
      d[`pa${i}`] = r?.a ?? null;
      d[`pb${i}`] = r?.b ?? null;
    });
    return d;
  });
}

function tooltipContent(lang: Lang, series: readonly ChartSeries[]) {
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
        {series.map((s, i) => (
          <div key={s.id} className="mt-1 tabular-nums">
            {series.length > 1 && <p style={{ color: s.color }}>{s.label}</p>}
            <p>
              A · {pointAt(d, `pa${i}`)?.label ?? '—'}: {fmt(lang, d[`a${i}`] as number | null)}{' '}
              <span style={{ color: 'var(--text-muted)' }}>
                {statusText(lang, pointAt(d, `pa${i}`))}
              </span>
            </p>
            <p>
              B · {pointAt(d, `pb${i}`)?.label ?? '—'}: {fmt(lang, d[`b${i}`] as number | null)}{' '}
              <span style={{ color: 'var(--text-muted)' }}>
                {statusText(lang, pointAt(d, `pb${i}`))}
              </span>
            </p>
          </div>
        ))}
      </div>
    );
  };
}

function ComparisonTable({ lang, series }: { lang: Lang; series: readonly ChartSeries[] }) {
  const delta = (r: AlignedRow): string =>
    r.a?.value != null && r.b?.value != null
      ? formatNumber(lang, r.a.value - r.b.value)
      : tr(lang, 'value.unavailable');
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs tabular-nums">
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
            {series.length > 1 && <th className="py-2 pr-3">{tr(lang, 'filter.metric')}</th>}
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
          {series.flatMap((s) =>
            s.rows.map((r) => (
              <tr key={`${s.id}-${r.index}`} style={{ borderBottom: '1px solid var(--border)' }}>
                {series.length > 1 && <td className="py-1.5 pr-3">{s.label}</td>}
                <td className="py-1.5 pr-3">{r.index + 1}</td>
                <td className="py-1.5 pr-3">{r.a?.label ?? '—'}</td>
                <td className="py-1.5 pr-3 font-medium">{fmt(lang, r.a?.value)}</td>
                <td className="py-1.5 pr-3">{r.b?.label ?? '—'}</td>
                <td className="py-1.5 pr-3 font-medium">{fmt(lang, r.b?.value)}</td>
                <td className="py-1.5 pr-3">{delta(r)}</td>
                <td className="py-1.5" style={{ color: 'var(--text-muted)' }}>
                  {[statusText(lang, r.a), statusText(lang, r.b)].filter(Boolean).join(' / ')}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A/B chart aligned by relative position (day 1 of A against day 1 of B, never by absolute date).
 * A is solid, B dashed/outlined, so the distinction never relies on colour; gaps stay gaps; a pair of
 * isolated points renders as side-by-side bars. Several series share one axis only inside one unit.
 */
export function ComparisonChart({
  lang,
  title,
  series,
  chartType,
  labelA,
  labelB,
}: ComparisonChartProps) {
  const [showTable, setShowTable] = useState(false);
  const data = toData(series);
  const asBars = chartType === 'bar' || data.length < 3;
  const content = tooltipContent(lang, series);
  const multi = series.length > 1;
  const dense = data.length > 90;
  const legend = (value: string): string => {
    const i = Number(value.slice(1));
    const name = multi ? `${series[i]?.label} · ` : '';
    return `${name}${value.startsWith('a') ? `A ${labelA}` : `B ${labelB}`}`;
  };
  return (
    <section
      className="rounded-lg border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={`${tr(lang, 'cmp.chartLabel')}: ${title}`}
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
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'chart.noData')}
        </p>
      ) : showTable ? (
        <ComparisonTable lang={lang} series={series} />
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {asBars ? (
              <BarChart data={data}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="position" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip cursor={{ fill: 'var(--chart-hover)' }} content={content} />
                <Legend formatter={legend} />
                {series.flatMap((s, i) => [
                  <Bar
                    key={`a${i}`}
                    dataKey={`a${i}`}
                    fill={s.color}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={!dense}
                  />,
                  <Bar
                    key={`b${i}`}
                    dataKey={`b${i}`}
                    fill={s.color}
                    fillOpacity={0.35}
                    stroke={s.color}
                    strokeDasharray="4 2"
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={!dense}
                  />,
                ])}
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
                <Legend formatter={legend} />
                {series.flatMap((s, i) => [
                  <Line
                    key={`a${i}`}
                    dataKey={`a${i}`}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={dense ? false : { r: 3 }}
                    connectNulls={false}
                    isAnimationActive={!dense}
                  />,
                  <Line
                    key={`b${i}`}
                    dataKey={`b${i}`}
                    stroke={s.color}
                    strokeWidth={2}
                    strokeDasharray="6 4"
                    dot={dense ? false : { r: 3 }}
                    connectNulls={false}
                    isAnimationActive={!dense}
                  />,
                ])}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
