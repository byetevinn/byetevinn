// @vitest-environment jsdom
import '../../../../../tests/helpers/setup.js';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoverageBounds, DateSelection } from '../../../data/date-range-presets.js';
import DateRangePopover from '../DateRangePopover.js';

afterEach(cleanup);

const bounds = (dailyAvailable: boolean): CoverageBounds => ({
  refDate: '2026-02-05',
  minDate: '2024-01-01',
  dailyAvailable,
  rollingDays: [],
  years: ['2024', '2025', '2026'],
  months: ['2024-01', '2025-12', '2026-02'],
});
const initial: DateSelection = { preset: 'history', from: '2024-01-01', to: '2026-02-05' };
const dflt: DateSelection = { preset: '30d', from: '2026-01-07', to: '2026-02-05' };

function setup(daily: boolean, lang: 'en' | 'pt-BR' = 'en') {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(
    <DateRangePopover
      lang={lang}
      bounds={bounds(daily)}
      initial={initial}
      defaultSelection={dflt}
      onApply={onApply}
      onCancel={onCancel}
      anchorRef={{ current: document.body }}
    />,
  );
  return { onApply, onCancel };
}

describe('DateRangePopover draft semantics', () => {
  it('draft changes do not apply until Apply; Reset restores the default draft only', () => {
    const { onApply, onCancel } = setup(true);
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    expect(onApply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(onApply).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Apply period' }));
    expect(onApply).toHaveBeenCalledWith(dflt);
  });

  it('Cancel never applies the draft', () => {
    const { onApply, onCancel } = setup(true);
    fireEvent.click(screen.getByRole('button', { name: 'Last 90 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('unavailable daily coverage disables day presets, starts on months and invents no days', () => {
    const { onApply } = setup(false);
    for (const n of ['Last 7 days', 'Last 90 days'])
      expect((screen.getByRole('button', { name: n }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('radio', { name: 'Months' }).getAttribute('aria-checked')).toBe('true');
    expect(document.querySelector('.rdp-month')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply period' }));
    expect(onApply).toHaveBeenCalledWith(initial);
  });

  it('uses Portuguese labels', () => {
    setup(true, 'pt-BR');
    for (const n of ['Últimos 7 dias', 'Restaurar', 'Cancelar', 'Aplicar período'])
      expect(screen.getByRole('button', { name: n })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Dias' })).toBeTruthy();
  });
});
