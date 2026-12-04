import {
  Archive,
  Ban,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarFold,
  CalendarMinus,
  CalendarRange,
  Columns2,
  GitCompareArrows,
  History,
  Layers,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { ComparePref, GranularityPref } from '../../app/providers/AppContext.js';
import { tr, type Lang } from '../i18n/i18n.js';
import type { PresetId } from '../data/date-range-presets.js';
import type { ListboxOption } from './ListboxSelect.js';

/** Neutral (theme-aware, muted) icon for generic controls; metrics keep their semantic MetricIcon. */
export function ControlIcon({ icon: Icon }: { icon: LucideIcon }): ReactNode {
  return (
    <Icon className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
  );
}

const ico = (icon: LucideIcon): ReactNode => <ControlIcon icon={icon} />;

export const PRESET_ICONS: Record<PresetId, LucideIcon> = {
  '7d': CalendarDays,
  '30d': CalendarRange,
  '90d': CalendarClock,
  '365d': CalendarFold,
  'this-month': CalendarCheck,
  'this-year': CalendarCheck,
  'prev-year': History,
  history: Archive,
  custom: CalendarRange,
};

export function granularityOptions(
  lang: Lang,
  dailyAllowed: boolean,
): ListboxOption<GranularityPref>[] {
  return [
    ...(dailyAllowed
      ? [{ value: 'day' as const, label: tr(lang, 'filter.day'), icon: ico(CalendarDays) }]
      : []),
    { value: 'month', label: tr(lang, 'filter.month'), icon: ico(CalendarRange) },
    { value: 'year', label: tr(lang, 'filter.yearGran'), icon: ico(CalendarClock) },
  ];
}

export function compareOptions(lang: Lang): ListboxOption<ComparePref>[] {
  return [
    { value: 'none', label: tr(lang, 'filter.none'), icon: ico(Ban) },
    { value: 'today', label: tr(lang, 'cmp.today'), icon: ico(CalendarDays) },
    { value: 'last7', label: tr(lang, 'cmp.last7'), icon: ico(CalendarRange) },
    { value: 'last30', label: tr(lang, 'cmp.last30'), icon: ico(CalendarRange) },
    { value: 'prev-month', label: tr(lang, 'filter.prevMonth'), icon: ico(CalendarMinus) },
    { value: 'prev-year', label: tr(lang, 'filter.prevYear'), icon: ico(History) },
    { value: 'years', label: tr(lang, 'cmp.years'), icon: ico(GitCompareArrows) },
    { value: 'periods', label: tr(lang, 'cmp.periods'), icon: ico(Columns2) },
  ];
}

/** Numeric years share a single calendar icon (no decorative per-year symbols). */
export function yearOptions(years: readonly string[], withEmpty: boolean): ListboxOption<string>[] {
  const icon = ico(CalendarDays);
  return [
    ...(withEmpty ? [{ value: '', label: '—', icon }] : []),
    ...years.map((y) => ({ value: y, label: y, icon })),
  ];
}

export function scopeOptions(lang: Lang, years: readonly string[]): ListboxOption<string>[] {
  return [
    { value: 'all', label: tr(lang, 'hist.scopeAll'), icon: ico(Layers) },
    { value: 'history', label: tr(lang, 'filter.history'), icon: ico(Archive) },
    ...years.map((y) => ({ value: y, label: y, icon: ico(CalendarDays) })),
  ];
}
