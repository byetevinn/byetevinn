import type { ComparePref, UrlFilterState } from '../../app/providers/AppContext.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import { controlStyle, Field } from './RangeFields.js';

interface Props {
  lang: Lang;
  filters: UrlFilterState;
  years: readonly string[];
  maxDate: string;
  onChange: (patch: Partial<UrlFilterState>) => void;
}

const base = 'ui-control rounded border px-2 py-1.5 text-sm';

/** Compare selector plus the parameters of an explicit comparison (two years or two intervals). */
export function CompareFields({ lang, filters, years, maxDate, onChange }: Props) {
  const { compare } = filters;
  const select = (mode: ComparePref): void => {
    // Prefill with the two most recent years so the explicit mode never starts without a valid pair.
    if (mode === 'years') onChange({ compare: mode, ya: years[0] ?? '', yb: years[1] ?? '' });
    else if (mode === 'periods') onChange({ compare: mode, af: '', at: '', bf: '', bt: '' });
    else onChange({ compare: mode, ya: '', yb: '', af: '', at: '', bf: '', bt: '' });
  };
  const date = (key: 'af' | 'at' | 'bf' | 'bt', label: string) => (
    <Field label={label}>
      <input
        type="date"
        value={filters[key]}
        max={maxDate}
        onChange={(e) => onChange({ [key]: e.target.value })}
        className={base}
        style={controlStyle}
      />
    </Field>
  );
  return (
    <>
      <Field label={tr(lang, 'filter.compare')}>
        <select
          value={compare}
          onChange={(e) => select(e.target.value as ComparePref)}
          className={base}
          style={controlStyle}
        >
          <option value="none">{tr(lang, 'filter.none')}</option>
          <option value="prev-month">{tr(lang, 'filter.prevMonth')}</option>
          <option value="prev-year">{tr(lang, 'filter.prevYear')}</option>
          <option value="years">{tr(lang, 'cmp.years')}</option>
          <option value="periods">{tr(lang, 'cmp.periods')}</option>
        </select>
      </Field>
      {compare === 'years' &&
        (['ya', 'yb'] as const).map((k) => (
          <Field key={k} label={tr(lang, k === 'ya' ? 'cmp.yearA' : 'cmp.yearB')}>
            <select
              value={filters[k]}
              onChange={(e) => onChange({ [k]: e.target.value })}
              className={base}
              style={controlStyle}
            >
              <option value="">—</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </Field>
        ))}
      {compare === 'periods' && (
        <>
          {date('af', tr(lang, 'cmp.fromA'))}
          {date('at', tr(lang, 'cmp.toA'))}
          {date('bf', tr(lang, 'cmp.fromB'))}
          {date('bt', tr(lang, 'cmp.toB'))}
        </>
      )}
    </>
  );
}
