import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import type { UrlFilterState } from '../../../app/providers/AppContext.js';
import { buildCsvExport, buildJsonExport, sanitizeCsvCell } from '../export-utils.js';

const baseFilters: UrlFilterState = {
  area: 'activity',
  metric: 'commitsObserved',
  range: 'history',
  granularity: 'month',
  chart: 'bar',
  compare: 'none',
  year: '',
  lang: 'en',
};

describe('export-utils (CSV & JSON)', () => {
  it('neutralizes CSV formula injection prefixes', () => {
    expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
    expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeCsvCell('\t=1')).toBe("'\t=1");
  });

  it('respects suppressed/unavailable cells in CSV and never leaks private fields', () => {
    const sup = structuredClone(syntheticFixtures()['suppressed']!);
    sup.periods[0]!.metrics.commitsObserved = { status: 'suppressed', value: null };
    const csv = buildCsvExport(sup, baseFilters);
    expect(csv).toContain('period,granularity,metric,value,status,period_state');
    expect(csv).toContain('suppressed');
    expect(csv).not.toContain('ghp_');
  });

  it('produces versioned filtered JSON export matching active granularity', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const json = buildJsonExport(full, { ...baseFilters, granularity: 'day' });
    // full fixture does not have daily granularity available -> falls back to month
    expect(json.exportSchemaVersion).toBe('1.0.0');
    expect(json.filters.granularity).toBe('month');
    expect(json.periods.every((p) => p.period.granularity === 'month')).toBe(true);
  });
});
