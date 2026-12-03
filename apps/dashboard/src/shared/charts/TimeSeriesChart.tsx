import { useState } from 'react';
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
}

export function TimeSeriesChart({
  lang,
  title,
  data,
  chartType,
  onChartTypeChange,
  color = 'var(--series-1)',
}: TimeSeriesChartProps) {
  const [showTable, setShowTable] = useState(false);

  return (
    <section
      className="rounded-lg border p-4"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
      aria-label={title}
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
                className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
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
                className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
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
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs"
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
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs tabular-nums">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-4">Period</th>
                <th className="py-2 pr-4">Value</th>
                <th className="py-2">Status</th>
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
                    {row.metricStatus}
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
              <BarChart data={[...data]}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                />
                <Bar dataKey="value" fill={color} radius={[3, 3, 0, 0]} />
              </BarChart>
            ) : (
              <LineChart data={[...data]}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={11} />
                <YAxis stroke="var(--text-muted)" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--border)',
                    color: 'var(--text)',
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={color}
                  strokeWidth={2}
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
