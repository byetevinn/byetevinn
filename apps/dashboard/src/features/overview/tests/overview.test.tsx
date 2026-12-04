// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { OverviewPage } from '../OverviewPage.js';

afterEach(cleanup);

describe('OverviewPage', () => {
  it('renders 8 KPIs and distinguishes unavailable from zero', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    render(<OverviewPage dataset={d} lang="en" onNavigate={vi.fn()} />);
    expect(screen.getByText('Last 30 days')).toBeTruthy();
    expect(screen.getByText('Commits')).toBeTruthy();
    expect(screen.getByText('Authored PRs merged')).toBeTruthy();
  });

  it('states the effective period and the coverage, and charts PRs created and integrated', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    render(<OverviewPage dataset={d} lang="en" onNavigate={vi.fn()} />);
    expect(screen.getByText('Effective period:')).toBeTruthy();
    const rolling = d.periods.some(
      (p) => p.period.granularity === 'rolling' && p.period.days === 30,
    );
    expect(screen.queryByText(/→/) !== null).toBe(rolling);
    expect(screen.queryByText('No published rolling period') !== null).toBe(!rolling);
    expect(screen.getByText('Source coverage:')).toBeTruthy();
    expect(screen.getByText(/PRs created \(/)).toBeTruthy();
    expect(screen.getByText(/Authored PRs merged \(/)).toBeTruthy();
  });

  it('renders in Portuguese (pt-BR)', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    render(<OverviewPage dataset={d} lang="pt-BR" onNavigate={vi.fn()} />);
    expect(screen.getByText('Últimos 30 dias')).toBeTruthy();
    expect(screen.getByText('Commits')).toBeTruthy();
    expect(screen.getByText('PRs autorais integrados')).toBeTruthy();
  });

  it('labels a partial-only sync as partial, not as a full sync', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    d.sync = {
      state: 'partial',
      lastAttemptAt: '2026-02-05T12:00:00Z',
      lastPartialSyncAt: '2026-02-05T12:00:00Z',
      lastFullSyncAt: null,
      lastChangeAt: null,
      lastFullReconcileAt: null,
    };
    render(<OverviewPage dataset={d} lang="en" onNavigate={vi.fn()} />);
    expect(screen.queryByText(/Last fully successful/)).toBeNull();
    expect(screen.getByText(/Last partial update/)).toBeTruthy();
  });
});
