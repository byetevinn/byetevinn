// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RangeSelection } from '../../../shared/data/range-selection.js';
import { SelectionSummary } from '../SelectionSummary.js';

afterEach(cleanup);

const base: RangeSelection = {
  requested: { start: '2026-01-01', end: '2026-01-31' },
  represented: { start: '2026-01-01', end: '2026-01-31' },
  coverage: 'exact',
  granularity: 'day',
  points: [{ key: 'a', label: 'a', value: 1, state: 'complete', metricStatus: 'observed' }],
  boundaryPeriods: [],
  issues: [],
  referenceDate: '2026-02-04',
};

describe('SelectionSummary (progressive disclosure)', () => {
  it('requested = represented, exact, closed: no warning and no in-progress badge', () => {
    render(<SelectionSummary lang="en" selection={base} />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByTestId('period-in-progress')).toBeNull();
    expect(screen.queryByText('Requested period')).toBeNull();
  });

  it('details popover lists requested, represented, coverage, reference and granularity', () => {
    render(<SelectionSummary lang="en" selection={base} />);
    fireEvent.click(screen.getByRole('button', { name: /^Period details/ }));
    for (const t of [
      'Requested period',
      'Period represented',
      'Coverage',
      'Snapshot reference date',
      'Granularity',
    ])
      expect(screen.getByText(t)).toBeTruthy();
  });

  it('an open period shows exactly one compact indication, not a coverage warning', () => {
    const sel = { ...base, points: [{ ...base.points[0]!, state: 'partial' as const }] };
    render(<SelectionSummary lang="pt-BR" selection={sel} />);
    expect(screen.getAllByTestId('period-in-progress')).toHaveLength(1);
    expect(screen.getByText('Em andamento')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('requested != represented, partial coverage and issues stay visible', () => {
    const sel: RangeSelection = {
      ...base,
      represented: { start: '2026-01-05', end: '2026-01-31' },
      coverage: 'partial',
      issues: ['boundary_periods_excluded'],
    };
    render(<SelectionSummary lang="en" selection={sel} />);
    const status = screen.getByRole('status').textContent ?? '';
    expect(status).toMatch(/differs from the requested/);
    expect(status).toMatch(/Partial coverage/);
    expect(status.length).toBeGreaterThan(60);
  });
});
