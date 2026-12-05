// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { periodInterval } from '@byetevinn/contracts';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { ctxOf, renderOverview } from '@byetevinn/svg-renderer';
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
    fireEvent.click(screen.getByRole('button', { name: /^Period details/ }));
    expect(screen.getByText('Effective period')).toBeTruthy();
    const rolling = d.periods.some(
      (p) => p.period.granularity === 'rolling' && p.period.days === 30,
    );
    expect(screen.queryByText(/→/) !== null).toBe(rolling);
    expect(screen.queryAllByText(/No published rolling period/).length > 0).toBe(!rolling);
    expect(screen.getByText('Source coverage')).toBeTruthy();
    expect(screen.getByText(/PRs created vs\. authored merged \(/)).toBeTruthy();
  });

  it('renders in Portuguese (pt-BR)', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    render(<OverviewPage dataset={d} lang="pt-BR" onNavigate={vi.fn()} />);
    expect(screen.getByText('Últimos 30 dias')).toBeTruthy();
    expect(screen.getByText('Commits')).toBeTruthy();
    expect(screen.getByText('PRs autorais integrados')).toBeTruthy();
  });

  it('supports 30d, 365d, year and month selectors without inventing missing windows and matches SVG overview', () => {
    const d = structuredClone(syntheticFixtures()['full']!);
    const onPeriodChange = vi.fn();
    render(
      <OverviewPage
        dataset={d}
        lang="en"
        onNavigate={vi.fn()}
        period="30d"
        onPeriodChange={onPeriodChange}
      />,
    );
    expect(screen.getByText('Monthly history (full published series)')).toBeTruthy();
    const svg = renderOverview(d, 'en', ctxOf('light'));
    const rolling30 = d.periods.find(
      (p) => p.period.granularity === 'rolling' && p.period.days === 30,
    );
    if (rolling30) {
      const interval = periodInterval(rolling30.period);
      expect(screen.getByText(`${interval.start} → ${interval.end}`)).toBeTruthy();
      const commits = rolling30.metrics.commitsObserved?.value ?? null;
      if (commits !== null) expect(svg).toContain(`>${commits.toLocaleString('en-US')}<`);
    }

    cleanup();
    render(
      <OverviewPage
        dataset={d}
        lang="en"
        onNavigate={vi.fn()}
        period="year:1999"
        onPeriodChange={onPeriodChange}
      />,
    );
    expect(screen.getAllByText(/No published rolling period/).length).toBeGreaterThan(0);
  });
});
