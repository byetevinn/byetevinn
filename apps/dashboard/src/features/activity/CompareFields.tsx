import type { PublicDataset } from '@byetevinn/contracts';
import type { ComparePref, UrlFilterState } from '../../app/providers/AppContext.js';
import {
  getCoverageBounds,
  resolvePreset,
  type DateSelection,
} from '../../shared/data/date-range-presets.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { DateRangePicker } from '../../shared/ui/date-picker/DateRangePicker.js';
import { compareOptions, yearOptions } from '../../shared/ui/control-options.js';
import { ListboxSelect } from '../../shared/ui/ListboxSelect.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { Field } from './RangeFields.js';

interface Props {
  lang: Lang;
  dataset: PublicDataset;
  filters: UrlFilterState;
  years: readonly string[];
  onChange: (patch: Partial<UrlFilterState>) => void;
}

/** Compare selector plus the parameters of an explicit comparison (two years or two intervals). */
export function CompareFields({ lang, dataset, filters, years, onChange }: Props) {
  const { compare, af, at, bf, bt } = filters;
  const bounds = getCoverageBounds(dataset);
  const defaultSel = resolvePreset('30d', bounds);
  const selA: DateSelection =
    af && at ? { preset: 'custom', from: af, to: at } : { preset: 'custom', from: '', to: '' };
  const selB: DateSelection =
    bf && bt ? { preset: 'custom', from: bf, to: bt } : { preset: 'custom', from: '', to: '' };

  const select = (mode: ComparePref): void => {
    // Prefill with the two most recent years so the explicit mode never starts without a valid pair.
    if (mode === 'years') onChange({ compare: mode, ya: years[0] ?? '', yb: years[1] ?? '' });
    else if (mode === 'periods') onChange({ compare: mode, af: '', at: '', bf: '', bt: '' });
    else onChange({ compare: mode, ya: '', yb: '', af: '', at: '', bf: '', bt: '' });
  };
  return (
    <>
      <Field label={tr(lang, 'filter.compare')} help={<HelpTip lang={lang} topic="compare" />}>
        <ListboxSelect<ComparePref>
          value={compare}
          onChange={select}
          listLabel={tr(lang, 'filter.compare')}
          options={compareOptions(lang)}
        />
      </Field>
      {compare === 'years' &&
        (['ya', 'yb'] as const).map((k) => (
          <Field key={k} label={tr(lang, k === 'ya' ? 'cmp.yearA' : 'cmp.yearB')}>
            <ListboxSelect<string>
              value={filters[k]}
              onChange={(next) => onChange({ [k]: next })}
              listLabel={tr(lang, k === 'ya' ? 'cmp.yearA' : 'cmp.yearB')}
              options={yearOptions(years, true)}
            />
          </Field>
        ))}
      {compare === 'periods' && (
        <>
          <div className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-muted)' }}>
              {`${tr(lang, 'cmp.fromA')} – ${tr(lang, 'cmp.toA')}`}
            </span>
            <DateRangePicker
              lang={lang}
              dataset={dataset}
              value={selA}
              defaultSelection={defaultSel}
              label={`${tr(lang, 'cmp.fromA')} – ${tr(lang, 'cmp.toA')}`}
              onChange={(next) => onChange({ af: next.from, at: next.to })}
            />
          </div>
          <div className="flex flex-col gap-1 text-xs">
            <span style={{ color: 'var(--text-muted)' }}>
              {`${tr(lang, 'cmp.fromB')} – ${tr(lang, 'cmp.toB')}`}
            </span>
            <DateRangePicker
              lang={lang}
              dataset={dataset}
              value={selB}
              defaultSelection={defaultSel}
              label={`${tr(lang, 'cmp.fromB')} – ${tr(lang, 'cmp.toB')}`}
              onChange={(next) => onChange({ bf: next.from, bt: next.to })}
            />
          </div>
        </>
      )}
    </>
  );
}
