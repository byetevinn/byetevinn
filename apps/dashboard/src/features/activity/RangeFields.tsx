import type { ReactNode } from 'react';
import type { PublicDataset } from '@byetevinn/contracts';
import type { UrlFilterState } from '../../app/providers/AppContext.js';
import {
  getCoverageBounds,
  rangeToSelection,
  resolvePreset,
  selectionToRangePatch,
} from '../../shared/data/date-range-presets.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';

export const controlStyle = {
  backgroundColor: 'var(--bg)',
  borderColor: 'var(--border)',
  color: 'var(--text)',
} as const;

export function Field({
  label,
  help,
  children,
}: {
  label: string;
  /** Contextual help icon: a sibling of the label, so it never changes the control's name. */
  help?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative">
      <label className="flex flex-col gap-1 text-xs">
        <span style={{ color: 'var(--text-muted)' }}>{label}</span>
        {children}
      </label>
      {help && <span className="absolute -right-1 -top-3 sm:-top-2">{help}</span>}
    </div>
  );
}

interface RangeFieldsProps {
  lang: Lang;
  dataset: PublicDataset;
  filters: UrlFilterState;
  onChange: (patch: Partial<UrlFilterState>) => void;
}

/** Unified date range selector for Activity Explorer. */
export function RangeFields({ lang, dataset, filters, onChange }: RangeFieldsProps) {
  const bounds = getCoverageBounds(dataset);
  const value = rangeToSelection(filters, bounds);
  const defaultSel = resolvePreset('history', bounds);

  return (
    <div className="relative flex flex-col gap-1 text-xs">
      <span style={{ color: 'var(--text-muted)' }}>{tr(lang, 'filter.range')}</span>
      <span className="absolute -right-1 -top-3 sm:-top-2">
        <HelpTip lang={lang} topic="range" />
      </span>
      <DateRangePicker
        lang={lang}
        dataset={dataset}
        value={value}
        defaultSelection={defaultSel}
        label={tr(lang, 'filter.range')}
        onChange={(next) => onChange(selectionToRangePatch(next))}
      />
    </div>
  );
}
