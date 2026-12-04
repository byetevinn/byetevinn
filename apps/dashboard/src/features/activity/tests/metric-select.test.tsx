// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getMetricVisual } from '@byetevinn/design';
import type { MetricId } from '@byetevinn/contracts';
import { metricLabel } from '../../../shared/i18n/i18n.js';
import { MetricSelect } from '../../../shared/ui/MetricSelect.js';

const OPTIONS: readonly MetricId[] = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'reviewsSubmitted',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
];

function setup(value: MetricId = 'commitsObserved', lang: 'en' | 'pt-BR' = 'en') {
  const onChange = vi.fn();
  render(<MetricSelect lang={lang} value={value} options={OPTIONS} onChange={onChange} />);
  return { onChange, trigger: screen.getByRole('button') };
}

afterEach(cleanup);

describe('MetricSelect (semantic icons on every option)', () => {
  it('shows the selected metric icon + catalog color in the trigger', () => {
    const { trigger } = setup('prsMergedAuthored');
    const svg = trigger.querySelector('svg')!;
    expect(svg).toBeTruthy();
    expect(svg.style.color).not.toBe('');
    expect(trigger.textContent).toContain(metricLabel('en', 'prsMergedAuthored'));
  });

  it.each(OPTIONS)('option %s renders its own icon, color and localized label', (id) => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    const opt = screen.getAllByRole('option').find((o) => o.getAttribute('data-metric') === id)!;
    expect(opt.querySelector('svg')).toBeTruthy();
    expect(within(opt).getByText(metricLabel('en', id))).toBeTruthy();
    expect((opt.querySelector('svg') as SVGElement).style.color).not.toBe('');
    expect(getMetricVisual(id).icon).toBeTruthy();
  });

  it('lists all options in pt-BR and selects with click', () => {
    const { trigger, onChange } = setup('commitsObserved', 'pt-BR');
    fireEvent.click(trigger);
    expect(screen.getAllByRole('option')).toHaveLength(OPTIONS.length);
    fireEvent.click(screen.getByText(metricLabel('pt-BR', 'rawVolume')));
    expect(onChange).toHaveBeenCalledWith('rawVolume');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('supports keyboard: open, navigate, Enter selects, Escape closes and restores focus', () => {
    const { trigger, onChange } = setup('officialContributions');
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox');
    expect(list.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0]!.id);
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: 'End' });
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('excludedVolume');

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
