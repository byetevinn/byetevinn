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
  metrics: [],
  cmode: 'grouped',
  noMetric: false,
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

/** Minimal RFC-4180 CSV parser for rectangularity and round-trip assertions in tests. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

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
    const parsed = parseCsv(csv);
    expect(parsed[0]!.slice(0, 6)).toEqual([
      'record_type',
      'export_schema_version',
      'methodology',
      'data_scope',
      'metric',
      'unit',
    ]);
    expect(parsed.every((r) => r.length === parsed[0]!.length)).toBe(true);
    expect(csv).toContain('suppressed');
    expect(csv).not.toContain('ghp_');
  });

  it('produces versioned filtered JSON matching the selection (not the whole dataset)', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const json = buildJsonExport(full, { ...baseFilters, granularity: 'day' });
    expect(json.exportSchemaVersion).toBe('2.5.0');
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
    const quoted = sanitizeCsvCell('a,b\n"c"');
    expect(parseCsv(`h1,h2\n${quoted},ok\n`)[1]).toEqual(['a,b\n"c"', 'ok']);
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

  it('exports comparison with its own effective granularity (not chart granularity) and renders comparison even with empty main series', () => {
    const full = structuredClone(syntheticFixtures()['full']!);
    const yTpl = structuredClone(full.periods[0]!);
    full.periods.push(
      { ...structuredClone(yTpl), period: { granularity: 'year', year: 2022 }, state: 'complete' },
      { ...structuredClone(yTpl), period: { granularity: 'year', year: 2023 }, state: 'complete' },
    );
    const f: UrlFilterState = {
      ...baseFilters,
      granularity: 'month',
      range: 'custom',
      from: '2099-01-01',
      to: '2099-02-01', // empty main series
      compare: 'years',
      ya: '2023',
      yb: '2022',
    };
    const json = buildJsonExport(full, f);
    expect(json.periods).toHaveLength(0);
    expect(json.comparison).not.toBeNull();
    expect(json.comparison?.granularity).toBe('year'); // effective comparison granularity, NOT 'month'
    expect(json.comparison?.unit).toBe('commits');

    const csv = buildCsvExport(full, f);
    const parsed = parseCsv(csv);
    // header + legacy comparison row + series row + 1 aligned point; no invented series rows
    expect(parsed.map((r) => r[0])).toEqual([
      'record_type',
      'comparison',
      'comparison_series',
      'comparison_point',
    ]);
    expect(parsed.every((r) => r.length === 29)).toBe(true);
    expect(parsed[1]![0]).toBe('comparison');
    expect(parsed[1]![4]).toBe('commitsObserved');
    expect(parsed[1]![5]).toBe('commits');
    expect(parsed[1]![6]).toBe('year');
    expect(parsed[1]![14]).toBe('years');

    // Incomplete comparison forms (1, 2, 3 dates, all empty, impossible, inverted) fail safely
    const incompleteCases: Array<Partial<UrlFilterState>> = [
      { af: '2026-01-01' },
      { af: '2026-01-01', at: '2026-01-31' },
      { af: '2026-01-01', at: '2026-01-31', bf: '2025-01-01' },
      {},
      { af: '2026-02-30', at: '2026-03-01', bf: '2025-01-01', bt: '2025-01-31' },
      { af: '2026-02-01', at: '2026-01-01', bf: '2025-01-01', bt: '2025-02-01' },
    ];
    for (const patch of incompleteCases) {
      const incFilters: UrlFilterState = { ...baseFilters, compare: 'periods', ...patch };
      const incomplete = buildJsonExport(full, incFilters);
      expect(incomplete.comparison?.comparable).toBe(false);
      expect(incomplete.comparison?.reason).toBe('invalid_dates');
      const incCsv = parseCsv(buildCsvExport(full, incFilters));
      expect(incCsv.every((r) => r.length === 29)).toBe(true);
    }

    // Non-additive metric comparison rejects safely in both JSON and CSV
    const nonAdd = buildJsonExport(full, {
      ...baseFilters,
      metric: 'mergeRate',
      compare: 'periods',
      af: '2026-01-01',
      at: '2026-01-31',
      bf: '2025-01-01',
      bt: '2025-01-31',
    });
    expect(nonAdd.comparison?.comparable).toBe(false);
    expect(nonAdd.comparison?.reason).toBe('not_additive');
    expect(nonAdd.comparison?.unit).toBe('percent');

    const canary = 'CANARY=cmd|calc!A1';
    const canaryFields: Array<Partial<UrlFilterState>> = [
      { compare: 'years', ya: canary, yb: '2026' },
      { compare: 'years', ya: '2026', yb: canary },
      { compare: 'periods', af: canary, at: '2026-01-31', bf: '2025-01-01', bt: '2025-01-31' },
      { compare: 'periods', af: '2026-01-01', at: canary, bf: '2025-01-01', bt: '2025-01-31' },
      { compare: 'periods', af: '2026-01-01', at: '2026-01-31', bf: canary, bt: '2025-01-31' },
      { compare: 'periods', af: '2026-01-01', at: '2026-01-31', bf: '2025-01-01', bt: canary },
    ];
    for (const patch of canaryFields) {
      const cf = { ...baseFilters, ...patch };
      expect(() => buildJsonExport(full, cf)).toThrow();
      expect(buildCsvExport(full, cf)).not.toContain('CANARY');
    }
  });

  it('identifies the local-only account-activity scope when the dataset declares it, and omits it otherwise', () => {
    const plain = syntheticFixtures()['full']!;
    expect(buildJsonExport(plain, baseFilters)).not.toHaveProperty('activityScope');
    const scoped = {
      ...structuredClone(plain),
      activityScope: 'account-activity' as const,
      localOnly: true as const,
    };
    const json = buildJsonExport(scoped, baseFilters);
    expect(json.activityScope).toBe('account-activity');
    expect(json.localOnly).toBe(true);
    const lines = buildCsvExport({ ...scoped, synthetic: false }, baseFilters)
      .trim()
      .split('\n');
    expect(lines.slice(1).every((l) => l.includes(':account-activity'))).toBe(true);
  });
});
