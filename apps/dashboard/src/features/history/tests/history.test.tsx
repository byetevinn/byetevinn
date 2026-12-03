// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { calendarDays } from '../calendar-state.js';
import { HistoryPage } from '../HistoryPage.js';
import { RecordsTable } from '../RecordsTable.js';

afterEach(cleanup);
const full = () => structuredClone(syntheticFixtures()['full']!);

describe('calendarDays', () => {
  it('keeps zero observed, partial, unavailable, suppressed, no coverage and future distinct', () => {
    const d = full();
    const mk = (date: string, over: object) => ({
      period: { granularity: 'day' as const, date },
      state: 'complete' as const,
      metrics: {},
      ...over,
    });
    d.periods = [
      mk('2026-03-01', { metrics: { activeDays: { status: 'observed', value: 1 } } }),
      mk('2026-03-02', { metrics: { activeDays: { status: 'zero', value: 0 } } }),
      mk('2026-03-03', {
        metrics: { activeDays: { status: 'partial', value: 1 } },
        state: 'partial',
      }),
      mk('2026-03-04', { metrics: { activeDays: { status: 'unavailable', value: null } } }),
      mk('2026-03-05', { metrics: { activeDays: { status: 'suppressed', value: null } } }),
      mk('2026-03-06', { metrics: {} }),
      mk('2026-03-07', {
        metrics: { activeDays: { status: 'future', value: null } },
        state: 'future',
      }),
    ] as typeof d.periods;
    const { days, basis } = calendarDays(d);
    expect(basis).toBe('activeDays');
    expect(days.map((x) => x.kind)).toEqual([
      'active',
      'none-observed',
      'partial',
      'unavailable',
      'suppressed',
      'no-coverage',
      'future',
    ]);
  });

  it('falls back to commits only when the dataset has no active-day cells, and says so', () => {
    const d = full();
    d.granularity.day = 'available';
    d.periods = [
      {
        period: { granularity: 'day', date: '2026-03-01' },
        state: 'complete',
        metrics: { commitsObserved: { status: 'observed', value: 2 } },
      },
    ] as typeof d.periods;
    expect(calendarDays(d).basis).toBe('commitsObserved');
  });
});

describe('HistoryPage i18n and records', () => {
  it('renders without hard-coded English in Portuguese', () => {
    const d = full();
    render(<HistoryPage dataset={d} lang="pt-BR" />);
    expect(screen.queryByText('Calendar')).toBeNull();
    expect(screen.queryByText('Scope')).toBeNull();
    expect(screen.getAllByText('Escopo').length).toBeGreaterThan(0);
  });

  it('lists tied periods in a consultable way and flags incomplete coverage', () => {
    const records = [
      {
        metric: 'commitsObserved',
        window: { kind: 'history' },
        granularity: 'day',
        status: 'incomplete',
        value: 9,
        periods: ['2026-01-02', '2026-01-09', '2026-02-01'],
        tieCount: 3,
        coverage: { from: '2025-01-01', to: '2026-02-04', complete: false },
      },
    ] as never;
    render(<RecordsTable records={records} lang="en" />);
    expect(screen.getByText(/\+2 tied periods/)).toBeTruthy();
    expect(screen.getByText('2026-02-01')).toBeTruthy();
    expect(screen.getByText(/Lower bound/)).toBeTruthy();
    expect(screen.getByText(/2025-01-01/)).toBeTruthy();
  });
});
