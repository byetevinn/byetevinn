import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import type { UrlFilterState } from '../../../app/providers/AppContext.js';
import {
  buildCsvExport,
  buildJsonExport,
  safeExportFilename,
  sanitizeCsvCell,
  selectionFor,
} from '../export-utils.js';

const baseFilters: UrlFilterState = {
  area: 'activity',
  metric: 'commitsObserved',
  range: 'history',
  granularity: 'month',
  chart: 'bar',
  compare: 'none',
  ya: '',
  yb: '',
  af: '',
  at: '',
  bf: '',
  bt: '',
  ovp: '30d',
  year: '',
  month: '',
  from: '',
  to: '',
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

  it('produces versioned filtered JSON matching the selection (not the whole dataset)', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const json = buildJsonExport(full, { ...baseFilters, granularity: 'day' });
    expect(json.exportSchemaVersion).toBe('2.1.0');
    expect(json.filters.granularity).toBe('month'); // daily unavailable -> monthly
    expect(json.selection.issues).toContain('granularity_unavailable');
    expect(json.periods.every((p) => p.period.granularity === 'month')).toBe(true);
    expect(json.periods.every((p) => p.metric === 'commitsObserved')).toBe(true);
    expect(JSON.stringify(json)).not.toContain('"sync"');
  });

  it('CSV, JSON and chart series share the same selection', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const f = {
      ...baseFilters,
      range: 'year' as const,
      year: '2026',
      granularity: 'month' as const,
    };
    const sel = selectionFor(full, f);
    const csvRows = buildCsvExport(full, f).trim().split(String.fromCharCode(10)).slice(1);
    expect(csvRows).toHaveLength(sel.points.length);
    expect(buildJsonExport(full, f).periods).toHaveLength(sel.points.length);
    expect(csvRows.every((r) => r.includes('synthetic-preview'))).toBe(true);
  });

  it('keeps negative values and zero distinct from absence; neutralizes injection', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    const rec = d.periods.find((p) => p.period.granularity === 'month' && p.state === 'complete')!;
    rec.metrics.netGrowth = { status: 'observed', value: -100 };
    rec.metrics.issuesCreated = { status: 'zero', value: 0 };
    const mk = (metric: 'netGrowth' | 'issuesCreated') => ({
      ...baseFilters,
      metric,
      range: 'history' as const,
    });
    expect(buildCsvExport(d, mk('netGrowth'))).toContain(',-100,observed,');
    expect(buildCsvExport(d, mk('issuesCreated'))).toContain(',0,zero,');
    expect(sanitizeCsvCell('=HYPERLINK("x")')).toMatch(/^"'=/);
  });

  it('invalid ranges export an empty selection and sanitized file names', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const f = { ...baseFilters, range: 'custom' as const, from: '2099-01-01', to: '2099-02-01' };
    expect(buildCsvExport(full, f).trim().split(String.fromCharCode(10))).toHaveLength(1);
    expect(buildJsonExport(full, f).selection.issues).toContain('future_date');
    expect(safeExportFilename('csv', { ...baseFilters, year: '../x', range: 'year' })).not.toMatch(
      /\.\.|\//,
    );
  });

  it('canaries injected through filters/URL never reach CSV values, headers, JSON selection or file names', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const canary = 'CANARY=cmd|calc!A1';
    const f = {
      ...baseFilters,
      range: 'custom' as const,
      from: canary,
      to: canary,
      year: canary,
      month: canary,
    };
    expect(buildCsvExport(full, f)).not.toContain('CANARY');
    // the JSON contract refuses (fail closed) instead of echoing free text
    expect(() => buildJsonExport(full, f)).toThrow();
    for (const kind of ['csv', 'json'] as const)
      expect(safeExportFilename(kind, f)).toMatch(/^[A-Za-z0-9._-]+$/);
  });

  it('exports the active comparison in JSON and CSV and rejects canaries in comparison fields', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const years = full.periods
      .filter((p) => p.period.granularity === 'year')
      .map((p) => String((p.period as { year: number }).year));
    const f: UrlFilterState = {
      ...baseFilters,
      compare: years.length >= 2 ? 'years' : 'prev-month',
      ya: years[0] ?? '',
      yb: years[1] ?? '',
    };
    const json = buildJsonExport(full, f);
    expect(json.comparison).not.toBeNull();
    expect(json.comparison?.mode).toBe(f.compare);
    expect(json.comparison?.metric).toBe(f.metric);
    const csv = buildCsvExport(full, f);
    expect(csv).toContain('compare_mode,compare_a,compare_a_total');
    expect(csv).toContain(f.compare);

    const canary = 'CANARY=cmd|calc!A1';
    expect(() =>
      buildJsonExport(full, { ...baseFilters, compare: 'years', ya: canary, yb: '2026' }),
    ).toThrow();
    expect(() =>
      buildJsonExport(full, {
        ...baseFilters,
        compare: 'periods',
        af: canary,
        at: '2026-01-31',
        bf: '2025-01-01',
        bt: '2025-01-31',
      }),
    ).toThrow();
  });
});
