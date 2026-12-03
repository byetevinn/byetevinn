import { periodKey, type PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import { buildSeries } from '../../shared/data/metrics-helpers.js';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Neutralizes spreadsheet formula injection (OWASP CSV injection prevention). */
export function sanitizeCsvCell(raw: string): string {
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return /[",\n\r]/.test(escaped) ? `"${escaped}"` : escaped;
}

export function buildCsvExport(dataset: PublicDataset, filters: UrlFilterState): string {
  const effectiveGran =
    filters.granularity === 'day' && dataset.granularity.day !== 'available'
      ? 'month'
      : filters.granularity;
  const points = buildSeries(dataset, filters.metric, effectiveGran);
  const header = ['period', 'granularity', 'metric', 'value', 'status', 'period_state'].join(',');
  const rows = points.map((p) => {
    const valueCell =
      p.metricStatus === 'suppressed'
        ? 'suppressed'
        : p.metricStatus === 'unavailable' || p.value === null
          ? 'unavailable'
          : String(p.value);
    return [
      sanitizeCsvCell(p.label),
      sanitizeCsvCell(effectiveGran),
      sanitizeCsvCell(filters.metric),
      sanitizeCsvCell(valueCell),
      sanitizeCsvCell(p.metricStatus),
      sanitizeCsvCell(p.state),
    ].join(',');
  });
  return [header, ...rows].join('\n') + '\n';
}

export interface FilteredJsonExport {
  exportSchemaVersion: '1.0.0';
  datasetSchemaVersion: string;
  methodologyVersion: string;
  synthetic: boolean;
  dataScope: PublicDataset['dataScope'];
  displayTimezone: string;
  filters: {
    metric: UrlFilterState['metric'];
    granularity: UrlFilterState['granularity'];
    range: UrlFilterState['range'];
  };
  coverage: PublicDataset['coverage'];
  sync: PublicDataset['sync'];
  periods: PublicDataset['periods'];
}

export function buildJsonExport(
  dataset: PublicDataset,
  filters: UrlFilterState,
): FilteredJsonExport {
  const effectiveGran =
    filters.granularity === 'day' && dataset.granularity.day !== 'available'
      ? 'month'
      : filters.granularity;
  const periods = dataset.periods
    .filter((p) => p.period.granularity === effectiveGran)
    .sort((a, b) => periodKey(a.period).localeCompare(periodKey(b.period)));
  return {
    exportSchemaVersion: '1.0.0',
    datasetSchemaVersion: dataset.schemaVersion,
    methodologyVersion: dataset.methodologyVersion,
    synthetic: dataset.synthetic,
    dataScope: dataset.dataScope,
    displayTimezone: dataset.displayTimezone,
    filters: {
      metric: filters.metric,
      granularity: effectiveGran,
      range: filters.range,
    },
    coverage: dataset.coverage,
    sync: dataset.sync,
    periods,
  };
}

export function safeExportFilename(ext: 'csv' | 'json', filters: UrlFilterState): string {
  const g = filters.granularity.replace(/[^a-z0-9-]/gi, '');
  const m = filters.metric.replace(/[^a-z0-9-]/gi, '');
  return `byetevinn-${m}-${g}.${ext}`;
}
