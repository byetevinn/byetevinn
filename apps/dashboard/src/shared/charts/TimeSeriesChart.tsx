import { useEffect, useState } from 'react';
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
import { BarChart3, LineChart as LineIcon, Table as TableIcon } from 'lucide-react';
import type { SeriesPoint } from '../data/metrics-helpers.js';
import { formatNumber, tr, type Lang } from '../i18n/i18n.js';

interface TimeSeriesChartProps {
  lang: Lang;
  title: string;
  data: readonly SeriesPoint[];
  chartType: 'bar' | 'line';
  onChartTypeChange?: (next: 'bar' | 'line') => void;
  color?: string;
  primaryLabel?: string;
  secondaryData?: readonly SeriesPoint[];
  secondaryLabel?: string;
  secondaryColor?: string;
}

const DENSE_POINTS = 200;

function compactTick(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(v);
}

/** Tooltip content in the interface language, with the value status (never a bare number). */
function localizedTooltip(
  lang: Lang,
  data: readonly SeriesPoint[],
  secondaryData?: readonly SeriesPoint[],
  primaryLabel?: string,
  secondaryLabel?: string,
) {
  return function Content({
    active,
    label,
  }: {
    active?: boolean | undefined;
    label?: string | number | undefined;
  }) {
    if (!active) return null;
    const p = data.find((d) => d.label === String(label));
    if (!p) return null;
    const s = secondaryData?.find((d) => d.label === String(label));
    return (
      <div
        className="rounded border px-2.5 py-1.5 text-xs shadow-md"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--border)',
          color: 'var(--text)',
        }}
      >
        <p className="font-semibold">{p.label}</p>
        <p className="tabular-nums">
          {primaryLabel ? `${primaryLabel}: ` : ''}
          {p.value === null ? tr(lang, 'value.unavailable') : formatNumber(lang, p.value)}
        </p>
        {s && (
          <p className="tabular-nums">
            {secondaryLabel ? `${secondaryLabel}: ` : ''}
            {s.value === null ? tr(lang, 'value.unavailable') : formatNumber(lang, s.value)}
          </p>
        )}
        <p style={{ color: 'var(--text-muted)' }}>
          {p.state === 'partial' ? '◐ ' : ''}
          {tr(lang, `status.${p.metricStatus}`)}
        </p>
      </div>
    );
  };
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export function TimeSeriesChart({
  lang,
  title,
  data,
  chartType,
  onChartTypeChange,
  color = 'var(--series-1)',
  primaryLabel,
  secondaryData,
  secondaryLabel,
  secondaryColor = 'var(--series-2)',
}: TimeSeriesChartProps) {
  const [showTable, setShowTable] = useState(false);
  const reducedMotion = useReducedMotion();
  // Dense series (daily history): no entry animation and no per-point dots; every point is still drawn.
  const dense = data.length > DENSE_POINTS;
  const animate = !reducedMotion && !dense;
  const allMissing = data.length > 0 && data.every((d) => d.value === null);
  const chartData = data.map((p) => ({
    ...p,
    secondaryValue: secondaryData?.find((s) => s.label === p.label)?.value ?? null,
  }));

  return (
    <section
      className="rounded-lg border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={title}
      data-motion-reduced={reducedMotion ? 'true' : 'false'}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
          {title}
        </h3>
        <div className="flex items-center gap-1">
          {onChartTypeChange && (
            <>
              <button
                type="button"
                onClick={() => onChartTypeChange('bar')}
                aria-pressed={chartType === 'bar'}
                className="ui-control ui-press inline-flex min-h-11 items-center gap-1 rounded border px-2 py-1 text-xs sm:min-h-8"
                style={{
                  borderColor: chartType === 'bar' ? 'var(--accent)' : 'var(--border)',
                  color: chartType === 'bar' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                {tr(lang, 'chart.bar')}
              </button>
              <button
                type="button"
                onClick={() => onChartTypeChange('line')}
                aria-pressed={chartType === 'line'}
                className="ui-control ui-press inline-flex min-h-11 items-center gap-1 rounded border px-2 py-1 text-xs sm:min-h-8"
                style={{
                  borderColor: chartType === 'line' ? 'var(--accent)' : 'var(--border)',
                  color: chartType === 'line' ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                <LineIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {tr(lang, 'chart.line')}
              </button>
            </>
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

      {data.length === 0 || (!showTable && allMissing) ? (
        <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {data.length === 0 ? tr(lang, 'chart.noData') : tr(lang, 'value.unavailable')}
        </p>
      ) : showTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-4">{tr(lang, 'table.period')}</th>
                <th className="py-2 pr-4">{tr(lang, 'table.value')}</th>
                <th className="py-2">{tr(lang, 'table.status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.key} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td className="py-1.5 pr-4">{row.label}</td>
                  <td className="py-1.5 pr-4 font-medium">
                    {row.value === null
                      ? tr(lang, 'value.unavailable')
                      : formatNumber(lang, row.value)}
                  </td>
                  <td className="py-1.5" style={{ color: 'var(--text-muted)' }}>
                    {row.state === 'partial' ? '◐ ' : ''}
                    {tr(lang, `status.${row.metricStatus}`)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {chartType === 'bar' ? (
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} tickFormatter={compactTick} />
                <Tooltip
                  cursor={{ fill: 'var(--chart-hover)' }}
                  content={localizedTooltip(
                    lang,
                    data,
                    secondaryData,
                    primaryLabel,
                    secondaryLabel,
                  )}
                />
                <Bar
                  dataKey="value"
                  {...(primaryLabel ? { name: primaryLabel } : {})}
                  fill={color}
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={animate}
                  animationDuration={animate ? 420 : 0}
                />
                {secondaryData && (
                  <Bar
                    dataKey="secondaryValue"
                    {...(secondaryLabel ? { name: secondaryLabel } : {})}
                    fill={secondaryColor}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={animate}
                    animationDuration={animate ? 420 : 0}
                  />
                )}
              </BarChart>
            ) : (
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} tickFormatter={compactTick} />
                <Tooltip
                  cursor={{ stroke: 'var(--chart-hover-stroke)', strokeWidth: 1 }}
                  content={localizedTooltip(lang, data)}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={color}
                  strokeWidth={2}
                  dot={dense ? false : { r: 3 }}
                  connectNulls={false}
                  isAnimationActive={animate}
                  animationDuration={animate ? 420 : 0}
                />
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
