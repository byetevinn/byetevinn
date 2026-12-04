import type { PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import type { SeriesGranularity } from '../../shared/data/range-selection.js';
import { buildMultiComparison, type SeriesModel } from '../activity/multi-comparison.js';
import { cell } from './csv-cell.js';
import { EXPORT_SCHEMA_VERSION, type ComparisonSeriesExport } from './export-schema.js';
import type { RangeSelection } from '../../shared/data/range-selection.js';

const side = (p: { label: string; value: number | null; metricStatus: string } | null) =>
  p
    ? { date: p.label, value: p.value, status: p.metricStatus }
    : { date: null, value: null, status: null };

function toExport(s: SeriesModel, mode: 'grouped' | 'separate'): ComparisonSeriesExport {
  const { outcome, rows, summary } = s.model;
  return {
    id: s.id,
    metrics: s.metrics,
    unit: s.unit,
    mode,
    granularity: outcome.granularity,
    a: outcome.a,
    b: outcome.b,
    comparable: outcome.result.comparable,
    delta: summary.totalDelta,
    ratioPercent: summary.totalRatioPercent,
    durationMismatch: summary.durationMismatch,
    daysA: summary.days.a,
    daysB: summary.days.b,
    dailyAverage: summary.avg
      ? { a: summary.avg.a, b: summary.avg.b, delta: summary.avg.delta }
      : null,
    ...(outcome.result.reason ? { reason: outcome.result.reason } : {}),
    points: rows.map((r) => ({ index: r.index + 1, a: side(r.a), b: side(r.b) })),
  };
}

/** The very same multi-series model the chart, table and summary render, flattened for export. */
export function comparisonSeriesFor(
  dataset: PublicDataset,
  filters: UrlFilterState,
  granularity: SeriesGranularity,
): ComparisonSeriesExport[] {
  if (filters.compare === 'none') return [];
  const multi = buildMultiComparison(dataset, filters, granularity);
  if (!multi) return [];
  return multi.groups.flatMap((g) => g.series.map((s) => toExport(s, multi.mode)));
}

/** Per-series summary rows plus one row per aligned point (A/B real dates), same 29 columns. */
export function csvSeriesRows(
  dataset: PublicDataset,
  filters: UrlFilterState,
  granularity: RangeSelection['granularity'],
  scope: string,
): string[] {
  const num = (n: number | null): string => cell(n === null ? '' : String(n), true);
  const head = (type: string, id: string, unit: string, gran: string): string[] => [
    cell(type),
    cell(EXPORT_SCHEMA_VERSION),
    cell(dataset.methodologyVersion),
    cell(scope),
    cell(id),
    cell(unit),
    cell(gran),
  ];
  const out: string[] = [];
  for (const s of comparisonSeriesFor(dataset, filters, granularity)) {
    const pad = (n: number): string[] => Array.from({ length: n }, () => '');
    out.push(
      [
        ...head('comparison_series', s.id, s.unit, s.granularity),
        cell(s.comparable ? 'exact' : s.a.coverage),
        ...pad(6),
        cell(filters.compare),
        cell(s.a.label),
        cell(s.a.interval?.start ?? ''),
        cell(s.a.interval?.end ?? ''),
        cell(s.a.coverage),
        num(s.a.total),
        cell(s.b.label),
        cell(s.b.interval?.start ?? ''),
        cell(s.b.interval?.end ?? ''),
        cell(s.b.coverage),
        num(s.b.total),
        cell(String(s.comparable)),
        num(s.delta),
        num(s.ratioPercent),
        cell(s.reason ?? ''),
      ].join(','),
    );
    for (const p of s.points) {
      out.push(
        [
          ...head('comparison_point', s.id, s.unit, s.granularity),
          cell(''),
          cell(String(p.index), true),
          cell(''),
          cell(`${p.a.status ?? ''}/${p.b.status ?? ''}`),
          ...pad(3),
          cell(filters.compare),
          cell(p.a.date ?? ''),
          ...pad(3),
          num(p.a.value),
          cell(p.b.date ?? ''),
          ...pad(3),
          num(p.b.value),
          ...pad(4),
        ].join(','),
      );
    }
  }
  return out;
}
