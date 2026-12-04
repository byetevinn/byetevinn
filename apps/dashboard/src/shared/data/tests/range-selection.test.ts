import { describe, expect, it } from 'vitest';
import type { PublicDataset } from '@byetevinn/contracts';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { addDays } from '@byetevinn/contracts';
import { isRealDate, rollingTotal, selectSeries, type RangeRequest } from '../range-selection.js';

type Rec = PublicDataset['periods'][number];

function days(from: string, n: number): Rec[] {
  return Array.from({ length: n }, (_, i) => ({
    period: { granularity: 'day' as const, date: addDays(from, i) },
    state: 'complete' as const,
    metrics: { prsCreated: { status: 'observed' as const, value: 1 } },
  }));
}

function months(list: string[]): Rec[] {
  return list.map((m) => ({
    period: { granularity: 'month' as const, month: m },
    state: 'complete' as const,
    metrics: { prsCreated: { status: 'observed' as const, value: 5 } },
  }));
}

function ds(periods: Rec[], generatedAt = '2026-03-10T15:00:00Z'): PublicDataset {
  const base = syntheticDataset();
  return {
    ...base,
    generatedAt,
    granularity: { day: 'available', month: 'available', year: 'available' },
    periods,
  };
}

const req = (p: Partial<RangeRequest>): RangeRequest => ({
  metric: 'prsCreated',
  granularity: 'day',
  range: '30d',
  year: '',
  month: '',
  from: '',
  to: '',
  ...p,
});

describe('selectSeries', () => {
  const daily = ds(days('2025-01-01', 430)); // through 2026-03-06

  it('30 dias em granularidade diária retorna 30 dias reais', () => {
    const s = selectSeries(ds(days('2026-01-01', 69)), req({}));
    expect(s.requested).toEqual({ start: '2026-02-09', end: '2026-03-10' });
    expect(s.points).toHaveLength(30);
    expect(s.coverage).toBe('exact');
    expect(s.represented?.end).toBe('2026-03-10');
  });

  it('30 dias com cobertura completa é exact', () => {
    const s = selectSeries(
      ds(days('2026-01-01', 69)),
      req({ range: 'custom', from: '2026-02-01', to: '2026-03-10' }),
    );
    expect(s.coverage).toBe('exact');
    expect(s.points).toHaveLength(38);
  });

  it('365 dias diários não é truncado a 12 pontos', () => {
    const s = selectSeries(daily, req({ range: '365d' }));
    expect(s.points.length).toBeGreaterThan(300);
  });

  it('mensal + 30 dias não soma dois meses: exclui meses de fronteira', () => {
    const s = selectSeries(
      ds(months(['2026-01', '2026-02', '2026-03'])),
      req({ granularity: 'month' }),
    );
    // March (clamped to the reference date, 03-01..03-10) lies fully inside; Jan/Feb cross or miss.
    expect(s.points.map((p) => p.key)).toEqual(['month:2026-03']);
    expect(s.boundaryPeriods).toEqual(['month:2026-02']);
    expect(s.coverage).toBe('partial');
  });

  it('anual + 30 dias não devolve anos', () => {
    const d = ds([{ period: { granularity: 'year', year: 2025 }, state: 'complete', metrics: {} }]);
    expect(selectSeries(d, req({ granularity: 'year' })).points).toHaveLength(0);
  });

  it('intervalo atravessando dois meses e dois anos', () => {
    const d = ds(days('2025-12-20', 30));
    const s = selectSeries(d, req({ range: 'custom', from: '2025-12-25', to: '2026-01-05' }));
    expect(s.points).toHaveLength(12);
    expect(s.coverage).toBe('exact');
  });

  it('ano bissexto e meses de durações diferentes', () => {
    const d = ds(days('2024-01-01', 366), '2025-06-01T12:00:00Z');
    expect(selectSeries(d, req({ range: 'month', month: '2024-02' })).points).toHaveLength(29);
    expect(selectSeries(d, req({ range: 'month', month: '2023-02' })).points).toHaveLength(0);
    expect(selectSeries(d, req({ range: 'year', year: '2024' })).points).toHaveLength(366);
    const m = ds(months(['2024-02', '2025-02']), '2025-06-01T12:00:00Z');
    expect(
      selectSeries(m, req({ granularity: 'month', range: 'year', year: '2024' })).points,
    ).toHaveLength(1);
  });

  it('mês e ano selecionados', () => {
    const s = selectSeries(daily, req({ range: 'month', month: '2025-03' }));
    expect(s.points).toHaveLength(31);
    expect(s.coverage).toBe('exact');
  });

  it('mês corrente é recortado na data de referência', () => {
    const s = selectSeries(ds(days('2026-03-01', 10)), req({ range: 'month', month: '2026-03' }));
    expect(s.requested).toEqual({ start: '2026-03-01', end: '2026-03-10' });
    expect(s.coverage).toBe('exact');
  });

  it('histórico disponível', () => {
    const s = selectSeries(
      ds(months(['2025-01', '2025-02'])),
      req({ granularity: 'month', range: 'history' }),
    );
    expect(s.points).toHaveLength(2);
  });

  it('datas futuras, inválidas e invertidas', () => {
    const d = ds(days('2026-01-01', 10));
    expect(
      selectSeries(d, req({ range: 'custom', from: '2027-01-01', to: '2027-02-01' })).issues,
    ).toContain('future_date');
    expect(
      selectSeries(d, req({ range: 'custom', from: '2026-02-30', to: '2026-03-01' })).issues,
    ).toContain('invalid_date');
    expect(
      selectSeries(d, req({ range: 'custom', from: '2026-03-02', to: '2026-03-01' })).issues,
    ).toContain('inverted_range');
    expect(selectSeries(d, req({ range: 'year', year: '2099' })).issues).toContain('future_date');
    expect(selectSeries(d, req({ range: 'year' })).issues).toContain('missing_year');
    expect(selectSeries(d, req({ range: 'month' })).issues).toContain('missing_month');
  });

  it('granularidade diária indisponível cai para mensal e sinaliza', () => {
    const d = {
      ...ds(months(['2026-01'])),
      granularity: {
        day: 'suppressed' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
    };
    const s = selectSeries(d, req({ range: 'year', year: '2026' }));
    expect(s.granularity).toBe('month');
    expect(s.issues).toContain('granularity_unavailable');
  });

  it('dados futuros e indisponíveis não entram', () => {
    const d = ds([
      ...days('2026-03-01', 3),
      {
        period: { granularity: 'day', date: '2026-03-04' },
        state: 'future',
        metrics: { prsCreated: { status: 'future', value: null } },
      },
    ]);
    expect(selectSeries(d, req({ range: 'month', month: '2026-03' })).points).toHaveLength(3);
  });

  it('usa agregado rolling publicado quando casa com a referência', () => {
    const d = ds([
      {
        period: { granularity: 'rolling', days: 30, asOf: '2026-03-10' },
        state: 'complete',
        metrics: { prsCreated: { status: 'observed', value: 7 } },
      },
    ]);
    expect(rollingTotal(d, 'prsCreated', 30)).toEqual({ value: 7, status: 'observed' });
    expect(rollingTotal(d, 'prsCreated', 365)).toBeNull();
  });
});

describe('F48: isRealDate never throws', () => {
  it('rejects impossible calendar values instead of raising RangeError', () => {
    for (const bad of [
      '2026-99-99',
      '2026-00-10',
      '2026-13-01',
      '2026-02-30',
      '2025-02-29',
      '',
      'x',
      '2026-1-1',
      '2026-01-32',
    ])
      expect(() => isRealDate(bad), bad).not.toThrow();
    for (const bad of ['2026-99-99', '2026-00-10', '2026-02-30', '2025-02-29', '', '2026-01-32'])
      expect(isRealDate(bad), bad).toBe(false);
  });
  it('accepts real dates including leap days', () => {
    for (const ok of ['2024-02-29', '2000-02-29', '2026-12-31', '2026-01-01'])
      expect(isRealDate(ok), ok).toBe(true);
    expect(isRealDate('1900-02-29')).toBe(false);
  });
  it('a custom range with an impossible date is an invalid_date issue, not a crash', () => {
    const d = ds(days('2026-01-01', 10));
    const s = selectSeries(d, req({ range: 'custom', from: '2026-99-99', to: '2026-03-01' }));
    expect(s.issues).toContain('invalid_date');
    expect(s.points).toEqual([]);
    expect(s.coverage).toBe('none');
  });
});
