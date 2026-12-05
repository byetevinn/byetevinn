import { periodKey, type MetricId, type PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import { unitOf } from '../../shared/data/metric-groups.js';
import { comparisonSeriesFor, csvSeriesRows } from './export-comparison.js';
import { cell } from './csv-cell.js';
import { pickComparison } from '../activity/pick-comparison.js';
import { ExportSchema, EXPORT_SCHEMA_VERSION, type FilteredJsonExport } from './export-schema.js';

export { sanitizeCsvCell } from './csv-cell.js';

export { requestOf, selectionFor } from '../activity/selection.js';
import { selectionFor } from '../activity/selection.js';

const scopeLabel = (d: PublicDataset): string =>
  d.synthetic
    ? 'synthetic-preview'
    : d.activityScope
      ? `${d.dataScope}:${d.activityScope}`
      : d.dataScope;

const ALLOWED_COMPARE = new Set([
  'none',
  'prev-month',
  'prev-year',
  'years',
  'periods',
  'today',
  'last7',
  'last30',
]);

const CSV_HEADER = [
  'record_type',
  'export_schema_version',
  'methodology',
  'data_scope',
  'metric',
  'unit',
  'granularity',
  'coverage',
  'period',
  'value',
  'status',
  'period_state',
  'requested_start',
  'requested_end',
  'compare_mode',
  'side_a_label',
  'side_a_start',
  'side_a_end',
  'side_a_coverage',
  'side_a_total',
  'side_b_label',
  'side_b_start',
  'side_b_end',
  'side_b_coverage',
  'side_b_total',
  'comparable',
  'delta',
  'ratio_percent',
  'reason',
].join(',');

export const metricUnit = unitOf;

export function buildCsvExport(dataset: PublicDataset, filters: UrlFilterState): string {
  const sel = selectionFor(dataset, filters);
  const compareMode = ALLOWED_COMPARE.has(filters.compare) ? filters.compare : 'none';
  const cmp =
    compareMode === 'none'
      ? null
      : pickComparison(dataset, { ...filters, compare: compareMode }, sel.granularity);
  const unit = metricUnit(filters.metric);
  const scope = scopeLabel(dataset);
  const emptyCmp = Array.from({ length: 15 }, () => '');
  const emptySeries = Array.from({ length: 6 }, () => '');
  const rows = sel.points.map((p) => {
    // Zero and absence stay distinct: observed zero is "0", everything else carries its status.
    const value = p.value === null ? '' : String(p.value);
    return [
      cell('series'),
      cell(EXPORT_SCHEMA_VERSION),
      cell(dataset.methodologyVersion),
      cell(scope),
      cell(filters.metric),
      cell(unit),
      cell(sel.granularity),
      cell(sel.coverage),
      cell(p.label),
      cell(value, true),
      cell(p.metricStatus),
      cell(p.state),
      cell(sel.requested?.start ?? ''),
      cell(sel.requested?.end ?? ''),
      ...emptyCmp,
    ].join(',');
  });
  const lines = [CSV_HEADER, ...rows];
  if (cmp && compareMode !== 'none') {
    const cmpCoverage = cmp.result.comparable
      ? 'exact'
      : cmp.a.coverage === 'none' && cmp.b.coverage === 'none'
        ? 'none'
        : 'partial';
    const cmpRow = [
      cell('comparison'),
      cell(EXPORT_SCHEMA_VERSION),
      cell(dataset.methodologyVersion),
      cell(scope),
      cell(filters.metric),
      cell(unit),
      cell(cmp.granularity),
      cell(cmpCoverage),
      ...emptySeries,
      cell(compareMode),
      cell(cmp.a.label),
      cell(cmp.a.interval?.start ?? ''),
      cell(cmp.a.interval?.end ?? ''),
      cell(cmp.a.coverage),
      cell(cmp.a.total === null ? '' : String(cmp.a.total), true),
      cell(cmp.b.label),
      cell(cmp.b.interval?.start ?? ''),
      cell(cmp.b.interval?.end ?? ''),
      cell(cmp.b.coverage),
      cell(cmp.b.total === null ? '' : String(cmp.b.total), true),
      cell(String(cmp.result.comparable)),
      cell(cmp.result.delta === null ? '' : String(cmp.result.delta), true),
      cell(cmp.result.ratioPercent === null ? '' : String(cmp.result.ratioPercent), true),
      cell(cmp.result.reason ?? ''),
    ].join(',');
    lines.push(cmpRow);
  }
  lines.push(...csvSeriesRows(dataset, filters, sel.granularity, scope));
  return lines.join('\n') + '\n';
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
    ...(dataset.activityScope ? { activityScope: dataset.activityScope } : {}),
    ...(dataset.localOnly ? { localOnly: true as const } : {}),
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
      metrics: filters.metrics,
      compareGroupMode: filters.cmode,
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
            unit: metricUnit(filters.metric),
            granularity: cmp.granularity,
            a: cmp.a,
            b: cmp.b,
            comparable: cmp.result.comparable,
            delta: cmp.result.delta,
            ratioPercent: cmp.result.ratioPercent,
            ...(cmp.result.reason ? { reason: cmp.result.reason } : {}),
          }
        : null,
    comparisonSeries: comparisonSeriesFor(dataset, filters, sel.granularity),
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
