import { periodKey, type MetricId, type PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  selectSeries,
  type RangeRequest,
  type RangeSelection,
} from '../../shared/data/range-selection.js';
import { pickComparison } from '../activity/pick-comparison.js';
import { ExportSchema, EXPORT_SCHEMA_VERSION, type FilteredJsonExport } from './export-schema.js';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/** Neutralizes spreadsheet formula injection (OWASP CSV injection prevention). */
export function sanitizeCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

/** Legitimate numbers (including negatives such as net growth) are written as-is; text is sanitized. */
const cell = (raw: string, numeric = false): string =>
  numeric && PLAIN_NUMBER.test(raw) ? raw : sanitizeCsvCell(raw);

export function requestOf(filters: UrlFilterState): RangeRequest {
  return {
    metric: filters.metric,
    granularity: filters.granularity,
    range: filters.range,
    year: filters.year,
    month: filters.month,
    from: filters.from,
    to: filters.to,
  };
}

/** The one selection every consumer (chart, table, CSV, JSON) derives from. */
export const selectionFor = (dataset: PublicDataset, filters: UrlFilterState): RangeSelection =>
  selectSeries(dataset, requestOf(filters));

const scopeLabel = (d: PublicDataset): string => (d.synthetic ? 'synthetic-preview' : d.dataScope);

const CSV_HEADER = [
  'period',
  'granularity',
  'metric',
  'value',
  'status',
  'period_state',
  'requested_start',
  'requested_end',
  'coverage',
  'methodology',
  'data_scope',
].join(',');

const CMP_CSV_COLS = [
  'compare_mode',
  'compare_a',
  'compare_a_total',
  'compare_b',
  'compare_b_total',
  'compare_delta',
  'compare_ratio_percent',
  'compare_reason',
].join(',');

export function buildCsvExport(dataset: PublicDataset, filters: UrlFilterState): string {
  const sel = selectionFor(dataset, filters);
  const cmp = filters.compare === 'none' ? null : pickComparison(dataset, filters, sel.granularity);
  const header = cmp ? `${CSV_HEADER},${CMP_CSV_COLS}` : CSV_HEADER;
  const cmpTail = cmp
    ? [
        cell(filters.compare),
        cell(cmp.a.label),
        cell(cmp.a.total === null ? '' : String(cmp.a.total), true),
        cell(cmp.b.label),
        cell(cmp.b.total === null ? '' : String(cmp.b.total), true),
        cell(cmp.result.delta === null ? '' : String(cmp.result.delta), true),
        cell(cmp.result.ratioPercent === null ? '' : String(cmp.result.ratioPercent), true),
        cell(cmp.result.reason ?? ''),
      ]
    : [];
  const rows = sel.points.map((p) => {
    // Zero and absence stay distinct: observed zero is "0", everything else carries its status.
    const value = p.value === null ? '' : String(p.value);
    return [
      cell(p.label),
      cell(sel.granularity),
      cell(filters.metric),
      cell(value, true),
      cell(p.metricStatus),
      cell(p.state),
      cell(sel.requested?.start ?? ''),
      cell(sel.requested?.end ?? ''),
      cell(sel.coverage),
      cell(dataset.methodologyVersion),
      cell(scopeLabel(dataset)),
      ...cmpTail,
    ].join(',');
  });
  return [header, ...rows].join('\n') + '\n';
}

export type { FilteredJsonExport };

export function buildJsonExport(
  dataset: PublicDataset,
  filters: UrlFilterState,
): FilteredJsonExport {
  const sel = selectionFor(dataset, filters);
  const cmp = filters.compare === 'none' ? null : pickComparison(dataset, filters, sel.granularity);
  const keys = new Set(sel.points.map((p) => p.key));
  const periods = dataset.periods
    .filter((rec) => keys.has(periodKey(rec.period)))
    .sort((a, b) => periodKey(a.period).localeCompare(periodKey(b.period)))
    .map((rec) => ({
      period: rec.period,
      state: rec.state,
      metric: filters.metric as MetricId,
      value: rec.metrics[filters.metric] ?? { status: 'unavailable' as const, value: null },
    }));
  const out: FilteredJsonExport = {
    exportSchemaVersion: EXPORT_SCHEMA_VERSION,
    datasetSchemaVersion: dataset.schemaVersion,
    methodologyVersion: dataset.methodologyVersion,
    synthetic: dataset.synthetic,
    dataScope: dataset.dataScope,
    displayTimezone: dataset.displayTimezone,
    referenceDate: sel.referenceDate,
    filters: {
      metric: filters.metric,
      granularity: sel.granularity,
      range: filters.range,
      year: filters.year,
      month: filters.month,
      from: filters.from,
      to: filters.to,
      compare: filters.compare,
      ya: filters.ya,
      yb: filters.yb,
      af: filters.af,
      at: filters.at,
      bf: filters.bf,
      bt: filters.bt,
    },
    selection: {
      requested: sel.requested,
      represented: sel.represented,
      coverage: sel.coverage,
      boundaryPeriods: sel.boundaryPeriods,
      issues: sel.issues,
    },
    comparison:
      cmp && filters.compare !== 'none'
        ? {
            mode: filters.compare,
            metric: filters.metric,
            granularity: sel.granularity,
            a: cmp.a,
            b: cmp.b,
            comparable: cmp.result.comparable,
            delta: cmp.result.delta,
            ratioPercent: cmp.result.ratioPercent,
            ...(cmp.result.reason ? { reason: cmp.result.reason } : {}),
          }
        : null,
    periods,
  };
  // Runtime contract check: never emit something that does not satisfy the schema it declares.
  return ExportSchema.parse(out);
}

export function safeExportFilename(ext: 'csv' | 'json', filters: UrlFilterState): string {
  const clean = (s: string): string => s.replace(/[^a-z0-9-]/gi, '');
  const span =
    filters.range === 'custom'
      ? `${clean(filters.from)}_${clean(filters.to)}`
      : filters.range === 'year'
        ? clean(filters.year)
        : filters.range === 'month'
          ? clean(filters.month)
          : clean(filters.range);
  return `byetevinn-${clean(filters.metric)}-${clean(filters.granularity)}-${span}.${ext}`;
}
