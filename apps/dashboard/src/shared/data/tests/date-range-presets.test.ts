import { describe, expect, it } from 'vitest';
import { visualPreviewDataset } from '@byetevinn/contracts/fixtures';
import {
  countDaysInclusive,
  getCoverageBounds,
  isoToTzDate,
  isPresetSupported,
  lastDayOfMonth,
  ovpToSelection,
  rangeToSelection,
  resolvePreset,
  selectionToOvp,
  selectionToRangePatch,
  spCivilDate,
  tzDateToIso,
} from '../date-range-presets.js';

describe('date-range-presets', () => {
  it('converts UTC timestamps to America/Sao_Paulo civil dates across midnight', () => {
    // 02:30Z is 23:30 of the previous day in America/Sao_Paulo (UTC-3)
    expect(spCivilDate('2026-03-01T02:30:00Z')).toBe('2026-02-28');
    expect(spCivilDate('2026-03-01T03:00:00Z')).toBe('2026-03-01');
  });

  it('round-trips ISO dates through TZDate without off-by-one shift', () => {
    for (const iso of ['2024-02-29', '2026-01-01', '2026-12-31']) {
      const tz = isoToTzDate(iso);
      expect(tz).toBeDefined();
      expect(tzDateToIso(tz)).toBe(iso);
    }
    expect(isoToTzDate('2026-02-30')).toBeUndefined();
  });

  it('handles leap-year February in lastDayOfMonth', () => {
    expect(lastDayOfMonth('2024-02')).toBe('2024-02-29');
    expect(lastDayOfMonth('2025-02')).toBe('2025-02-28');
    expect(lastDayOfMonth('2026-04')).toBe('2026-04-30');
  });

  it('resolves presets and clamps them inside snapshot coverage bounds', () => {
    const dataset = visualPreviewDataset();
    const bounds = getCoverageBounds(dataset);
    const p7 = resolvePreset('7d', bounds);
    expect(countDaysInclusive(p7.from, p7.to)).toBe(7);
    expect(p7.to).toBe(bounds.refDate);

    const pThisMonth = resolvePreset('this-month', bounds);
    expect(pThisMonth.month).toBe(bounds.refDate.slice(0, 7));
    expect(pThisMonth.from).toBe(`${bounds.refDate.slice(0, 7)}-01`);

    const pPrevYear = resolvePreset('prev-year', bounds);
    const prevY = String(Number(bounds.refDate.slice(0, 4)) - 1);
    expect(pPrevYear.year).toBe(prevY);
    expect(pPrevYear.from).toBe(`${prevY}-01-01`);
    expect(pPrevYear.to).toBe(`${prevY}-12-31`);

    expect(isPresetSupported('7d', bounds)).toBe(
      bounds.dailyAvailable || bounds.rollingDays.includes(7),
    );
    expect(isPresetSupported('90d', bounds)).toBe(
      bounds.dailyAvailable || bounds.rollingDays.includes(90),
    );
    expect(isPresetSupported('30d', bounds)).toBe(true);
    expect(
      isPresetSupported('7d', { ...bounds, dailyAvailable: false, rollingDays: [7, 30, 90, 365] }),
    ).toBe(true);
    expect(
      isPresetSupported('90d', { ...bounds, dailyAvailable: false, rollingDays: [7, 30, 90, 365] }),
    ).toBe(true);
    expect(
      isPresetSupported('7d', { ...bounds, dailyAvailable: false, rollingDays: [30, 365] }),
    ).toBe(false);
  });

  it('round-trips DateSelection <-> ovp and RangeRequest patches', () => {
    const dataset = visualPreviewDataset();
    const bounds = getCoverageBounds(dataset);

    expect(selectionToOvp({ preset: '30d', from: '2026-11-05', to: '2026-12-04' })).toBe('30d');
    expect(
      selectionToOvp({ preset: 'custom', from: '2026-01-01', to: '2026-12-31', year: '2026' }),
    ).toBe('year:2026');
    expect(
      selectionToOvp({ preset: 'custom', from: '2026-03-01', to: '2026-03-31', month: '2026-03' }),
    ).toBe('month:2026-03');
    expect(selectionToOvp({ preset: 'custom', from: '2026-02-10', to: '2026-02-20' })).toBe(
      'custom:2026-02-10..2026-02-20',
    );

    const back = ovpToSelection('custom:2026-02-10..2026-02-20', bounds);
    expect(back).toEqual({ preset: 'custom', from: '2026-02-10', to: '2026-02-20' });

    expect(
      selectionToRangePatch({ preset: 'custom', from: '2026-02-10', to: '2026-02-20' }),
    ).toEqual({ range: 'custom', year: '', month: '', from: '2026-02-10', to: '2026-02-20' });

    const rBack = rangeToSelection(
      { range: 'year', year: '2025', month: '', from: '', to: '' },
      bounds,
    );
    expect(rBack).toEqual({ preset: 'custom', from: '2025-01-01', to: '2025-12-31', year: '2025' });
  });
});
