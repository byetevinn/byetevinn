// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { afterEach, describe, expect, it } from 'vitest';
import { MetricCard } from '../MetricCard.js';
import { SyncStatus } from '../SyncStatus.js';

afterEach(cleanup);

const full = () => structuredClone(syntheticFixtures()['full']!);

describe('SyncStatus (global, compact)', () => {
  it('a partial-only sync is partial, never a full sync; the attempt is not an update', () => {
    const d = full();
    d.sync = {
      state: 'partial',
      lastAttemptAt: '2026-02-05T12:00:00Z',
      lastPartialSyncAt: '2026-02-05T12:00:00Z',
      lastFullSyncAt: null,
      lastChangeAt: null,
      lastFullReconcileAt: null,
    };
    render(<SyncStatus lang="en" dataset={d} />);
    expect(screen.getByTestId('sync-status').getAttribute('data-sync-state')).toBe('partial');
    fireEvent.click(screen.getByRole('button', { name: /Data synchronization/ }));
    expect(screen.getByText(/Last partial update/)).toBeTruthy();
    expect(screen.queryByText(/Last fully successful/)).toBeNull();
    expect(screen.getByText(/An attempt is not a successful update/)).toBeTruthy();
    expect(screen.getByText(/America\/Sao_Paulo/)).toBeTruthy();
  });

  it('a failed refresh over a cached snapshot is never reported as up to date (PT-BR)', () => {
    const d = full();
    d.sync = { ...d.sync, state: 'ok' };
    render(<SyncStatus lang="pt-BR" dataset={d} cached />);
    expect(screen.getByTestId('sync-status').getAttribute('data-sync-state')).toBe('stale');
    fireEvent.click(screen.getByRole('button', { name: /Sincronização dos dados: Desatualizado/ }));
    expect(screen.getByText(/snapshot em cache/)).toBeTruthy();
  });

  it('failed and never keep their own short labels', () => {
    const d = full();
    d.sync = { ...d.sync, state: 'failed' };
    render(<SyncStatus lang="en" dataset={d} />);
    expect(screen.getByRole('button', { name: /Failed/ })).toBeTruthy();
  });
});

describe('MetricCard: no routine badge, exceptions preserved', () => {
  const badge = (container: HTMLElement) => container.querySelector('[title]');

  it('observed and zero show the value without a repeated status badge', () => {
    const a = render(
      <MetricCard lang="en" id="commitsObserved" value={{ value: 12, status: 'observed' }} />,
    );
    expect(a.container.textContent).toContain('12');
    expect(badge(a.container)).toBeNull();
    const z = render(<MetricCard lang="en" id="prsCreated" value={{ value: 0, status: 'zero' }} />);
    expect(z.container.textContent).toContain('0');
    expect(badge(z.container)).toBeNull();
  });

  it('a partial value under a shared open period drops the badge but keeps the lower-bound sign', () => {
    const { container } = render(
      <MetricCard
        lang="en"
        id="commitsObserved"
        value={{ value: 7, status: 'partial' }}
        sharedOpen
      />,
    );
    expect(container.textContent).toContain('≥ 7');
    expect(badge(container)).toBeNull();
  });

  it('an individual partial limit, n/a, suppressed and future keep their explicit badge', () => {
    const p = render(
      <MetricCard lang="en" id="commitsObserved" value={{ value: 7, status: 'partial' }} />,
    );
    expect(badge(p.container)?.getAttribute('title')).toMatch(/Partial/);
    for (const status of ['unavailable', 'suppressed', 'future'] as const) {
      const r = render(<MetricCard lang="en" id="prsCreated" value={{ value: null, status }} />);
      expect(badge(r.container), status).not.toBeNull();
    }
  });

  it('shows the comparison subtitle when given', () => {
    render(
      <MetricCard
        lang="en"
        id="commitsObserved"
        value={{ value: 12, status: 'observed' }}
        subtitle="Δ +2"
      />,
    );
    expect(screen.getByText('Δ +2')).toBeTruthy();
  });
});
