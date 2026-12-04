// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { METRIC_VISUAL_CATALOG } from '@byetevinn/design';
import type { MetricId } from '@byetevinn/contracts';
import { parseUrlState, serializeUrlState } from '../../../app/providers/AppContext.js';
import { tr } from '../../i18n/i18n.js';
import { MetricMultiSelect } from '../MetricMultiSelect.js';

const OPTIONS: readonly MetricId[] = [
  'officialContributions',
  'commitsObserved',
  'prsCreated',
  'issuesCreated',
  'linesAdded',
];

function setup(selected: MetricId[], lang: 'en' | 'pt-BR' = 'en') {
  const onChange = vi.fn();
  render(
    <MetricMultiSelect lang={lang} options={OPTIONS} selected={selected} onChange={onChange} />,
  );
  return { onChange, trigger: screen.getAllByRole('button')[0]! };
}
afterEach(cleanup);

describe('MetricMultiSelect', () => {
  it('summarises the selection in both languages', () => {
    for (const lang of ['en', 'pt-BR'] as const) {
      cleanup();
      let { trigger } = setup([], lang);
      expect(trigger.textContent).toBe(tr(lang, 'multi.pick'));
      cleanup();
      ({ trigger } = setup(['commitsObserved', 'prsCreated'], lang));
      expect(trigger.textContent).toBe(tr(lang, 'multi.count').replace('{n}', '2'));
      cleanup();
      ({ trigger } = setup([...OPTIONS], lang));
      expect(trigger.textContent).toContain(tr(lang, 'multi.all'));
    }
  });

  it('every option carries the canonical icon and color; toggling keeps the list open', () => {
    const { trigger, onChange } = setup(['commitsObserved']);
    fireEvent.click(trigger);
    const list = screen.getByRole('listbox');
    expect(list.getAttribute('aria-multiselectable')).toBe('true');
    const options = within(list).getAllByRole('option');
    expect(options).toHaveLength(OPTIONS.length);
    for (const o of options) {
      expect(o.querySelector('svg')).toBeTruthy();
      expect(
        METRIC_VISUAL_CATALOG[o.getAttribute('data-value') as keyof typeof METRIC_VISUAL_CATALOG],
      ).toBeTruthy();
    }
    fireEvent.click(options[2]!);
    expect(onChange).toHaveBeenCalledWith(['commitsObserved', 'prsCreated']);
    expect(screen.queryByRole('listbox')).not.toBeNull();
  });

  it('top action exposes mixed/true/false and selects or clears everything (not only groupable)', () => {
    const { trigger, onChange } = setup(['commitsObserved']);
    fireEvent.click(trigger);
    const action = screen.getByRole('checkbox');
    expect(action.getAttribute('aria-checked')).toBe('mixed');
    fireEvent.click(action);
    expect(onChange).toHaveBeenLastCalledWith([...OPTIONS]);
    cleanup();
    const again = setup([...OPTIONS]);
    fireEvent.click(again.trigger);
    expect(screen.getByRole('checkbox').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(again.onChange).toHaveBeenLastCalledWith([]);
  });

  it('keyboard: arrows move, Space toggles, Escape closes and returns focus', () => {
    const { trigger, onChange } = setup([]);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const list = screen.getByRole('listbox');
    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.keyDown(list, { key: ' ' });
    expect(onChange).toHaveBeenCalledWith(['commitsObserved']);
    fireEvent.keyDown(list, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

describe('URL for the empty and multi states', () => {
  it('round-trips metrics=none and keeps legacy links', () => {
    const s = parseUrlState('?metrics=none');
    expect(s.noMetric).toBe(true);
    expect(parseUrlState(serializeUrlState(s)).noMetric).toBe(true);
    expect(parseUrlState('?metric=prsCreated')).toMatchObject({ noMetric: false, metrics: [] });
  });
});
