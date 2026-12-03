// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { parseUrlState, serializeUrlState } from '../../../app/providers/AppContext.js';
import { ActivityPage } from '../ActivityPage.js';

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
});
