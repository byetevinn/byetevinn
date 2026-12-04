// @vitest-environment jsdom
import '../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compareOptions,
  granularityOptions,
  PRESET_ICONS,
  scopeOptions,
  yearOptions,
} from '../control-options.js';
import { ListboxSelect } from '../ListboxSelect.js';

afterEach(cleanup);

describe('control option builders', () => {
  it.each(['en', 'pt-BR'] as const)('every option has an icon and a visible label (%s)', (lang) => {
    const all = [
      ...granularityOptions(lang, true),
      ...compareOptions(lang),
      ...scopeOptions(lang, ['2025', '2026']),
      ...yearOptions(['2025', '2026'], true),
    ];
    for (const o of all) {
      expect(o.icon, o.value).toBeTruthy();
      expect(o.label.length).toBeGreaterThan(0);
    }
    expect(compareOptions(lang).map((o) => o.value)).toEqual([
      'none',
      'today',
      'last7',
      'last30',
      'prev-month',
      'prev-year',
      'years',
      'periods',
    ]);
  });

  it('hides daily granularity when unavailable and covers every preset id', () => {
    expect(granularityOptions('en', false).map((o) => o.value)).toEqual(['month', 'year']);
    expect(Object.keys(PRESET_ICONS)).toHaveLength(9);
  });
});

describe('ListboxSelect typeahead and selection', () => {
  const options = compareOptions('en');
  it('typeahead jumps to a matching label and Enter selects it', () => {
    const onChange = vi.fn();
    render(
      <ListboxSelect value="none" options={options} onChange={onChange} listLabel="Compare" />,
    );
    fireEvent.click(screen.getByRole('button'));
    const list = screen.getByRole('listbox');
    fireEvent.keyDown(list, { key: options[3]!.label[0]!.toLowerCase() });
    fireEvent.keyDown(list, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledTimes(1);
    const picked = options.find((o) => o.value === onChange.mock.calls[0]![0])!;
    expect(picked.label[0]!.toLowerCase()).toBe(options[3]!.label[0]!.toLowerCase());
    for (const o of screen.queryAllByRole('option')) expect(o.querySelector('svg')).toBeTruthy();
  });
});
