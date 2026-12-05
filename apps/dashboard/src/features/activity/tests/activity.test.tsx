// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { parseUrlState, serializeUrlState } from '../../../app/providers/AppContext.js';
import { ActivityPage } from '../ActivityPage.js';

afterEach(cleanup);

describe('URL state & ActivityPage', () => {
  it('parses and serializes valid URL params with safe defaults', () => {
    const parsed = parseUrlState('?area=activity&metric=prsCreated&granularity=year&lang=pt-BR');
    expect(parsed.area).toBe('activity');
    expect(parsed.metric).toBe('prsCreated');
    expect(parsed.granularity).toBe('year');
    expect(parsed.lang).toBe('pt-BR');

    const bad = parseUrlState('?area=hacked&metric=nonexistent&year=abc');
    expect(bad.area).toBe('overview');
    expect(bad.metric).toBe('commitsObserved');
    expect(bad.year).toBe('');

    expect(serializeUrlState(parsed)).toContain('area=activity');
  });

  it('shows daily granularity unavailability notice when day granularity is not authorized', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    const filters = parseUrlState('?area=activity&granularity=day');
    render(<ActivityPage dataset={d} filters={filters} onChange={vi.fn()} />);
    expect(
      screen.getByText('Daily granularity is not authorized or unavailable for this scope.'),
    ).toBeTruthy();
  });

  it('validates range parameters in the URL and round-trips them', () => {
    const ok = parseUrlState('?area=activity&range=custom&from=2026-01-05&to=2026-02-10');
    expect(ok.range).toBe('custom');
    expect(serializeUrlState(ok)).toContain('from=2026-01-05');
    expect(parseUrlState(serializeUrlState(ok).slice(0)).to).toBe('2026-02-10');
    // Invalid / inverted / incomplete combinations fall back to the default range.
    expect(parseUrlState('?range=custom&from=2026-02-30&to=2026-03-01').range).toBe('history');
    expect(parseUrlState('?range=custom&from=2026-03-02&to=2026-03-01').range).toBe('history');
    expect(parseUrlState('?range=year').range).toBe('history');
    // F48: impossible calendar values in a reloaded/shared URL fall back safely instead of throwing
    for (const q of [
      '?range=custom&from=2026-99-99&to=2026-03-01',
      '?range=custom&from=2026-01-01&to=2026-00-00',
      '?range=custom&from=&to=',
      '?from=2026-13-45&to=9999-99-99',
    ]) {
      expect(() => parseUrlState(q), q).not.toThrow();
      expect(parseUrlState(q).range, q).not.toBe('custom');
    }
    // reload / back-forward re-parse exactly what was serialized
    const custom = parseUrlState('?range=custom&from=2024-02-29&to=2026-01-05');
    expect(parseUrlState(serializeUrlState(custom))).toEqual(custom);
    expect(parseUrlState('?range=month&month=2026-13').range).toBe('history');
    expect(parseUrlState('?range=month&month=2026-02').month).toBe('2026-02');
  });

  it('renders requested period, represented period and coverage', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    const filters = parseUrlState('?area=activity&range=year&year=2026');
    render(<ActivityPage dataset={d} filters={filters} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Period details/ }));
    expect(screen.getAllByText(/Requested period/)[0]).toBeTruthy();
    expect(screen.getAllByText(/Coverage/)[0]).toBeTruthy();
  });

  it('round-trips comparison years, periods and overview period via URL and validates invalid inputs', () => {
    const yrs = parseUrlState('?area=activity&compare=years&ya=2026&yb=2025');
    expect(yrs.compare).toBe('years');
    expect(parseUrlState(serializeUrlState(yrs))).toEqual(yrs);

    const per = parseUrlState(
      '?area=activity&compare=periods&af=2026-01-01&at=2026-01-31&bf=2025-01-01&bt=2025-01-31',
    );
    expect(per.compare).toBe('periods');
    expect(parseUrlState(serializeUrlState(per))).toEqual(per);

    const ovp = parseUrlState('?ovp=year:2025');
    expect(ovp.ovp).toBe('year:2025');
    expect(parseUrlState(serializeUrlState(ovp))).toEqual(ovp);

    // Same year, inverted dates or impossible dates fall back safely to none / 30d.
    expect(parseUrlState('?compare=years&ya=2026&yb=2026').compare).toBe('none');
    expect(
      parseUrlState('?compare=periods&af=2026-02-01&at=2026-01-01&bf=2025-01-01&bt=2025-01-31')
        .compare,
    ).toBe('none');
    expect(
      parseUrlState('?compare=periods&af=2025-02-29&at=2025-03-01&bf=2024-02-01&bt=2024-02-29')
        .compare,
    ).toBe('none');
    expect(parseUrlState('?ovp=year:abcd').ovp).toBe('30d');
  });

  it('renders ComparisonPanel with metric, coverage and reason when comparison is active', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    const filters = parseUrlState('?area=activity&compare=prev-month');
    render(<ActivityPage dataset={d} filters={filters} onChange={vi.fn()} />);
    expect(screen.getByLabelText('Comparison between two periods')).toBeTruthy();
    expect(screen.getByText(/Δ \(A − B\)/)).toBeTruthy();
  });
});
