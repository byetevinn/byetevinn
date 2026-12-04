import type { ReactNode } from 'react';
import type { RangePref, UrlFilterState } from '../../app/providers/AppContext.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';

export const controlStyle = {
  backgroundColor: 'var(--bg)',
  borderColor: 'var(--border)',
  color: 'var(--text)',
} as const;

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs">
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      {children}
    </label>
  );
}

interface RangeFieldsProps {
  lang: Lang;
  filters: UrlFilterState;
  years: readonly string[];
  maxDate: string;
  onChange: (patch: Partial<UrlFilterState>) => void;
}

/** Range selector plus the parameters the chosen range needs (year, month, custom dates). */
export function RangeFields({ lang, filters, years, maxDate, onChange }: RangeFieldsProps) {
  const { range, year, month, from, to } = filters;
  return (
    <>
      <Field label={tr(lang, 'filter.range')}>
        <select
          value={range}
          onChange={(e) => onChange({ range: e.target.value as RangePref })}
          className="ui-control rounded border px-2 py-1.5 text-sm"
          style={controlStyle}
        >
          <option value="30d">{tr(lang, 'filter.30d')}</option>
          <option value="365d">{tr(lang, 'filter.365d')}</option>
          <option value="history">{tr(lang, 'filter.history')}</option>
          <option value="year">{tr(lang, 'filter.year')}</option>
          <option value="month">{tr(lang, 'filter.monthSel')}</option>
          <option value="custom">{tr(lang, 'filter.custom')}</option>
        </select>
      </Field>
      {range === 'year' && (
        <Field label={tr(lang, 'filter.year')}>
          <select
            value={year}
            onChange={(e) => onChange({ year: e.target.value })}
            className="ui-control rounded border px-2 py-1.5 text-sm"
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
      )}
      {range === 'month' && (
        <Field label={tr(lang, 'filter.monthSel')}>
          <input
            type="month"
            value={month}
            max={maxDate.slice(0, 7)}
            onChange={(e) => onChange({ month: e.target.value })}
            className="ui-control rounded border px-2 py-1.5 text-sm"
            style={controlStyle}
          />
        </Field>
      )}
      {range === 'custom' && (
        <>
          <Field label={tr(lang, 'filter.from')}>
            <input
              type="date"
              value={from}
              max={to || maxDate}
              onChange={(e) => onChange({ from: e.target.value })}
              className="ui-control rounded border px-2 py-1.5 text-sm"
              style={controlStyle}
            />
          </Field>
          <Field label={tr(lang, 'filter.to')}>
            <input
              type="date"
              value={to}
              min={from || undefined}
              max={maxDate}
              onChange={(e) => onChange({ to: e.target.value })}
              className="ui-control rounded border px-2 py-1.5 text-sm"
              style={controlStyle}
            />
          </Field>
        </>
      )}
    </>
  );
}
