import { TZDate } from '@daypicker/react';
import { addDays, type PublicDataset } from '@byetevinn/contracts';
import type { Lang } from '../i18n/i18n.js';
import { isRealDate } from './range-selection.js';

export type PickerMode = 'days' | 'months' | 'years';
export type PresetId =
  '7d' | '30d' | '90d' | '365d' | 'this-month' | 'this-year' | 'prev-year' | 'history' | 'custom';

export interface DateSelection {
  preset: PresetId;
  from: string;
  to: string;
  /** Optional explicit year/month tags when a single calendar year or month is selected. */
  year?: string;
  month?: string;
}

export interface CoverageBounds {
  refDate: string;
  minDate: string;
  dailyAvailable: boolean;
  rollingDays: readonly number[];
  years: string[];
  months: string[];
}

export const TZ = 'America/Sao_Paulo';

export function spCivilDate(isoTimestamp: string): string {
  const ms = Date.parse(isoTimestamp);
  if (!Number.isFinite(ms)) return '2026-01-01';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

export function isoToTzDate(iso: string): Date | undefined {
  if (!isRealDate(iso)) return undefined;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new TZDate(y, m - 1, d, 12, 0, 0, TZ);
}

export function tzDateToIso(date: Date | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getCoverageBounds(dataset: PublicDataset): CoverageBounds {
  const refDate = spCivilDate(dataset.generatedAt);
  const years = Array.from(
    new Set(
      dataset.periods.flatMap((p) =>
        p.period.granularity === 'year' ? [String(p.period.year)] : [],
      ),
    ),
  ).sort();
  const months = Array.from(
    new Set(
      dataset.periods.flatMap((p) =>
        p.period.granularity === 'month' && p.state !== 'future' ? [p.period.month] : [],
      ),
    ),
  ).sort();
  const covFroms = dataset.coverage.map((c) => c.from).filter((x): x is string => Boolean(x));
  const minMonth = months[0] ? `${months[0]}-01` : refDate;
  const minDate = covFroms.length > 0 ? covFroms.sort()[0]! : minMonth;
  const rollingDays = Array.from(
    new Set(
      dataset.periods.flatMap((p) => (p.period.granularity === 'rolling' ? [p.period.days] : [])),
    ),
  ).sort((a, b) => a - b);
  return {
    refDate,
    minDate: minDate <= refDate ? minDate : refDate,
    dailyAvailable: dataset.granularity.day === 'available',
    rollingDays,
    years,
    months,
  };
}

export function lastDayOfMonth(ym: string): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(d).padStart(2, '0')}`;
}

export function resolvePreset(preset: PresetId, bounds: CoverageBounds): DateSelection {
  const { refDate, minDate } = bounds;
  const clamp = (d: string) => (d < minDate ? minDate : d > refDate ? refDate : d);
  switch (preset) {
    case '7d':
      return { preset, from: clamp(addDays(refDate, -6)), to: refDate };
    case '30d':
      return { preset, from: clamp(addDays(refDate, -29)), to: refDate };
    case '90d':
      return { preset, from: clamp(addDays(refDate, -89)), to: refDate };
    case '365d':
      return { preset, from: clamp(addDays(refDate, -364)), to: refDate };
    case 'this-month': {
      const ym = refDate.slice(0, 7);
      return { preset, from: clamp(`${ym}-01`), to: refDate, month: ym };
    }
    case 'this-year': {
      const y = refDate.slice(0, 4);
      return { preset, from: clamp(`${y}-01-01`), to: refDate, year: y };
    }
    case 'prev-year': {
      const y = String(Number(refDate.slice(0, 4)) - 1);
      return { preset, from: `${y}-01-01`, to: `${y}-12-31`, year: y };
    }
    case 'history':
    default:
      return { preset: 'history', from: minDate, to: refDate };
  }
}

export function isPresetSupported(preset: PresetId, bounds: CoverageBounds): boolean {
  if (preset === 'prev-year') {
    const prevY = String(Number(bounds.refDate.slice(0, 4)) - 1);
    return bounds.years.includes(prevY) || bounds.months.some((m) => m.startsWith(`${prevY}-`));
  }
  if (preset === '7d') return bounds.dailyAvailable || bounds.rollingDays.includes(7);
  if (preset === '90d') return bounds.dailyAvailable || bounds.rollingDays.includes(90);
  return true;
}

export function countDaysInclusive(from: string, to: string): number {
  if (!isRealDate(from) || !isRealDate(to) || from > to) return 0;
  return (
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  );
}

export function formatCivilShort(lang: Lang, iso: string): string {
  if (!isRealDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat(lang === 'pt-BR' ? 'pt-BR' : 'en-US', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
}

export function formatSelectionSummary(
  lang: Lang,
  sel: DateSelection,
  trFn: (l: Lang, k: string) => string,
): string {
  if (sel.preset !== 'custom' && sel.preset !== 'prev-year') {
    const map: Record<string, string> = {
      '7d': 'picker.preset.7d',
      '30d': 'filter.30d',
      '90d': 'picker.preset.90d',
      '365d': 'filter.365d',
      'this-month': 'picker.preset.thisMonth',
      'this-year': 'picker.preset.thisYear',
      history: 'filter.history',
    };
    const key = map[sel.preset];
    if (key) return trFn(lang, key);
  }
  if (sel.year && sel.from === `${sel.year}-01-01` && sel.to === `${sel.year}-12-31`) {
    return sel.year;
  }
  if (sel.from && sel.to) {
    return `${formatCivilShort(lang, sel.from)} – ${formatCivilShort(lang, sel.to)}`;
  }
  return trFn(lang, 'picker.selectRange');
}

export function selectionToOvp(sel: DateSelection): string {
  if (
    sel.preset === '30d' ||
    sel.preset === '365d' ||
    sel.preset === '7d' ||
    sel.preset === '90d' ||
    sel.preset === 'history'
  ) {
    return sel.preset;
  }
  if (sel.preset === 'this-month' || sel.preset === 'this-year' || sel.preset === 'prev-year') {
    return sel.preset;
  }
  if (sel.year && sel.from === `${sel.year}-01-01`) return `year:${sel.year}`;
  if (sel.month && sel.from === `${sel.month}-01`) return `month:${sel.month}`;
  if (sel.from && sel.to) return `custom:${sel.from}..${sel.to}`;
  return '30d';
}

export function ovpToSelection(ovp: string, bounds: CoverageBounds): DateSelection {
  if (
    ovp === '7d' ||
    ovp === '30d' ||
    ovp === '90d' ||
    ovp === '365d' ||
    ovp === 'this-month' ||
    ovp === 'this-year' ||
    ovp === 'prev-year' ||
    ovp === 'history'
  ) {
    return resolvePreset(ovp, bounds);
  }
  if (ovp.startsWith('year:')) {
    const year = ovp.slice(5);
    if (/^\d{4}$/.test(year)) {
      const end = `${year}-12-31`;
      return {
        preset: 'custom',
        from: `${year}-01-01`,
        to: end > bounds.refDate ? bounds.refDate : end,
        year,
      };
    }
  }
  if (ovp.startsWith('month:')) {
    const month = ovp.slice(6);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      const end = lastDayOfMonth(month);
      return {
        preset: 'custom',
        from: `${month}-01`,
        to: end > bounds.refDate ? bounds.refDate : end,
        month,
      };
    }
  }
  if (ovp.startsWith('custom:')) {
    const [from = '', to = ''] = ovp.slice(7).split('..');
    if (isRealDate(from) && isRealDate(to) && from <= to) {
      return { preset: 'custom', from, to };
    }
  }
  return resolvePreset('30d', bounds);
}

export function selectionToRangePatch(sel: DateSelection): {
  range: '30d' | '365d' | 'history' | 'year' | 'month' | 'custom';
  year: string;
  month: string;
  from: string;
  to: string;
} {
  if (sel.preset === '30d' || sel.preset === '365d' || sel.preset === 'history') {
    return { range: sel.preset, year: '', month: '', from: '', to: '' };
  }
  if (
    sel.year &&
    (sel.preset === 'this-year' || sel.preset === 'prev-year' || sel.from === `${sel.year}-01-01`)
  ) {
    return { range: 'year', year: sel.year, month: '', from: '', to: '' };
  }
  if (sel.month && (sel.preset === 'this-month' || sel.from === `${sel.month}-01`)) {
    return { range: 'month', year: '', month: sel.month, from: '', to: '' };
  }
  return { range: 'custom', year: '', month: '', from: sel.from, to: sel.to };
}

export function rangeToSelection(
  req: { range: string; year: string; month: string; from: string; to: string },
  bounds: CoverageBounds,
): DateSelection {
  if (req.range === '30d' || req.range === '365d' || req.range === 'history') {
    return resolvePreset(req.range, bounds);
  }
  if (req.range === 'year' && /^\d{4}$/.test(req.year)) {
    const end = `${req.year}-12-31`;
    return {
      preset: 'custom',
      from: `${req.year}-01-01`,
      to: end > bounds.refDate ? bounds.refDate : end,
      year: req.year,
    };
  }
  if (req.range === 'month' && /^\d{4}-(0[1-9]|1[0-2])$/.test(req.month)) {
    const end = lastDayOfMonth(req.month);
    return {
      preset: 'custom',
      from: `${req.month}-01`,
      to: end > bounds.refDate ? bounds.refDate : end,
      month: req.month,
    };
  }
  if (req.range === 'custom' && isRealDate(req.from) && isRealDate(req.to) && req.from <= req.to) {
    return { preset: 'custom', from: req.from, to: req.to };
  }
  return resolvePreset('history', bounds);
}
