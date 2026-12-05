import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Table as TableIcon } from 'lucide-react';
import type { SeriesPoint } from '../data/metrics-helpers.js';
import { tr, type Lang } from '../i18n/i18n.js';
import type { ChartSeries } from './chart-series.js';
import { ChartTypeToggle } from './ChartTypeToggle.js';
import { ComparisonTable, fmtValue, statusText } from './ComparisonTable.js';
import { SeriesLegend } from './SeriesLegend.js';

export type { ChartSeries } from './chart-series.js';

interface ComparisonChartProps {
  lang: Lang;
  title: string;
  series: readonly ChartSeries[];
  chartType: 'bar' | 'line';
  /** `ab` (default): relative-index A/B. `single`: one range, series side by side on a common date axis. */
  mode?: 'ab' | 'single';
  labelA?: string;
  labelB?: string;
  /** Y axis label: one scale per chart, named. */
  axisLabel?: string;
  /** When given, the chart offers the bars/lines switch (shared with the single-series chart). */
  onChartTypeChange?: (next: 'bar' | 'line') => void;
}

type Datum = { position: string; xl: string } & Record<string, unknown>;
const pointAt = (d: Datum, key: string): SeriesPoint | null =>
  (d[key] as SeriesPoint | null | undefined) ?? null;

/** Flat recharts rows: `a<i>/b<i>` hold values, `pa<i>/pb<i>` keep the full points (real dates, status). */
function toData(series: readonly ChartSeries[]): Datum[] {
  const max = Math.max(0, ...series.map((s) => s.rows.length));
  return Array.from({ length: max }, (_, index) => {
    const d: Datum = { position: String(index + 1), xl: '' };
    series.forEach((s, i) => {
      const r = s.rows[index];
      d[`a${i}`] = r?.a?.value ?? null;
      d[`b${i}`] = r?.b?.value ?? null;
      d[`pa${i}`] = r?.a ?? null;
      d[`pb${i}`] = r?.b ?? null;
      if (!d.xl && r?.a) d.xl = r.a.label;
    });
    return d;
  });
}

function tooltipContent(lang: Lang, series: readonly ChartSeries[], ab: boolean) {
  const line = (tag: string, p: SeriesPoint | null, v: unknown, unit: string | undefined) => (
    <p>
      {tag}
      {p?.label ?? '—'}: {fmtValue(lang, v as number | null)}
      {unit && p?.value != null ? ` ${unit}` : ''}{' '}
      <span style={{ color: 'var(--text-muted)' }}>{statusText(lang, p)}</span>
    </p>
  );
  return function Content({
    active,
    payload,
    label,
  }: {
    active?: boolean | undefined;
    payload?: readonly { payload?: Datum }[] | undefined;
    label?: string | number | undefined;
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
        <p className="font-semibold">{ab ? `#${d.position}` : String(label ?? d.xl)}</p>
        {series.map((s, i) => (
          <div key={s.id} className="mt-1 tabular-nums">
            {(series.length > 1 || !ab) && <p style={{ color: s.color }}>{s.label}</p>}
            {line(ab ? 'A · ' : '', pointAt(d, `pa${i}`), d[`a${i}`], s.unit)}
            {ab && line('B · ', pointAt(d, `pb${i}`), d[`b${i}`], s.unit)}
          </div>
        ))}
      </div>
    );
  };
}

/**
 * Visual comparison chart. Series are drawn individually (never summed): bars side by side, or one
 * line each. A is solid, B dashed/outlined, so the distinction never relies on colour; gaps stay
 * gaps. All series share one named Y axis, so callers pass only series of one scale family.
 */
export function ComparisonChart({
  lang,
  title,
  series,
  chartType,
  mode = 'ab',
  labelA = '',
  labelB = '',
  axisLabel,
  onChartTypeChange,
}: ComparisonChartProps) {
  const [showTable, setShowTable] = useState(false);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const ab = mode === 'ab';
  // Toggling a legend entry re-renders only the drawn series, not the (large) flattened data.
  const data = useMemo(() => toData(series), [series]);
  const asBars = chartType === 'bar' || data.length < 3;
  const content = useMemo(() => tooltipContent(lang, series, ab), [lang, series, ab]);
  const dense = data.length > 90 || series.length * (ab ? 2 : 1) > 8;
  const toggle = (key: string): void =>
    setHidden((h) => {
      const next = new Set(h);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const shown = (key: string): boolean => !hidden.has(key);
  const yLabel = axisLabel
    ? {
        value: axisLabel,
        angle: -90,
        position: 'insideLeft',
        fontSize: 11,
        fill: 'var(--text-muted)',
      }
    : undefined;
  // An array, not a Fragment: Recharts only discovers axes/grid among the direct children.
  const axes = [
    <CartesianGrid key="grid" strokeDasharray="3 3" stroke="var(--border)" />,
    <XAxis key="x" dataKey={ab ? 'position' : 'xl'} stroke="var(--text-muted)" fontSize={11} />,
    <YAxis key="y" stroke="var(--text-muted)" fontSize={11} label={yLabel as never} />,
  ];
  return (
    <section
      className="rounded-lg border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={`${tr(lang, 'cmp.chartLabel')}: ${title}`}
      data-testid="comparison-chart"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <div className="flex items-center gap-1">
          {onChartTypeChange && (
            <ChartTypeToggle lang={lang} value={chartType} onChange={onChartTypeChange} />
          )}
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
      </div>
      {data.length === 0 ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {tr(lang, 'chart.noData')}
        </p>
      ) : showTable ? (
        <ComparisonTable lang={lang} series={series} mode={mode} />
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {asBars ? (
              <BarChart data={data}>
                {axes}
                <Tooltip cursor={{ fill: 'var(--chart-hover)' }} content={content} />
                {series.flatMap((s, i) => [
                  shown(`a${i}`) && (
                    <Bar
                      key={`a${i}`}
                      dataKey={`a${i}`}
                      fill={s.color}
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={!dense}
                    />
                  ),
                  ab && shown(`b${i}`) && (
                    <Bar
                      key={`b${i}`}
                      dataKey={`b${i}`}
                      fill={s.color}
                      fillOpacity={0.35}
                      stroke={s.color}
                      strokeDasharray="4 2"
                      radius={[3, 3, 0, 0]}
                      isAnimationActive={!dense}
                    />
                  ),
                ])}
              </BarChart>
            ) : (
              <LineChart data={data}>
                {axes}
                <Tooltip
                  cursor={{ stroke: 'var(--chart-hover-stroke)', strokeWidth: 1 }}
                  content={content}
                />
                {series.flatMap((s, i) => [
                  shown(`a${i}`) && (
                    <Line
                      key={`a${i}`}
                      dataKey={`a${i}`}
                      stroke={s.color}
                      strokeWidth={2}
                      dot={dense ? false : { r: 3 }}
                      connectNulls={false}
                      isAnimationActive={!dense}
                    />
                  ),
                  ab && shown(`b${i}`) && (
                    <Line
                      key={`b${i}`}
                      dataKey={`b${i}`}
                      stroke={s.color}
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      dot={dense ? false : { r: 3 }}
                      connectNulls={false}
                      isAnimationActive={!dense}
                    />
                  ),
                ])}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
      <SeriesLegend
        lang={lang}
        series={series}
        mode={mode}
        labelA={labelA}
        labelB={labelB}
        hidden={hidden}
        onToggle={toggle}
      />
    </section>
  );
}
