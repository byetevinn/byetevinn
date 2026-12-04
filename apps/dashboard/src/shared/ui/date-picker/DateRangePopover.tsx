import '@daypicker/react/style.css';
import { DayPicker, type DateRange } from '@daypicker/react';
import { enUS } from '@daypicker/react/locale/en-US';
import { ptBR } from '@daypicker/react/locale/pt-BR';
import { useEffect, useState } from 'react';
import { tr, type Lang } from '../../i18n/i18n.js';
import {
  countDaysInclusive,
  formatCivilShort,
  isPresetSupported,
  isoToTzDate,
  resolvePreset,
  tzDateToIso,
  TZ,
  type CoverageBounds,
  type DateSelection,
  type PickerMode,
  type PresetId,
} from '../../data/date-range-presets.js';
import { SegmentedControl } from '../SegmentedControl.js';
import { MonthGridPicker } from './MonthGridPicker.js';
import { YearGridPicker } from './YearGridPicker.js';

interface DateRangePopoverProps {
  lang: Lang;
  bounds: CoverageBounds;
  initial: DateSelection;
  defaultSelection: DateSelection;
  onApply: (next: DateSelection) => void;
  onCancel: () => void;
}

const PRESET_ORDER: ReadonlyArray<{ id: PresetId; labelKey: string }> = [
  { id: '7d', labelKey: 'picker.preset.7d' },
  { id: '30d', labelKey: 'filter.30d' },
  { id: '90d', labelKey: 'picker.preset.90d' },
  { id: '365d', labelKey: 'filter.365d' },
  { id: 'this-month', labelKey: 'picker.preset.thisMonth' },
  { id: 'this-year', labelKey: 'picker.preset.thisYear' },
  { id: 'prev-year', labelKey: 'picker.preset.prevYear' },
  { id: 'history', labelKey: 'filter.history' },
];

export default function DateRangePopover({
  lang,
  bounds,
  initial,
  defaultSelection,
  onApply,
  onCancel,
}: DateRangePopoverProps) {
  const [mode, setMode] = useState<PickerMode>(bounds.dailyAvailable ? 'days' : 'months');
  const [draft, setDraft] = useState<DateSelection>(initial);
  const [isWide, setIsWide] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );

  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const selectedRange: DateRange | undefined =
    draft.from && draft.to
      ? { from: isoToTzDate(draft.from), to: isoToTzDate(draft.to) }
      : draft.from
        ? { from: isoToTzDate(draft.from), to: undefined }
        : undefined;

  const minTz = isoToTzDate(bounds.minDate);
  const maxTz = isoToTzDate(bounds.refDate);
  const daysCount = countDaysInclusive(draft.from, draft.to);
  const isValid = daysCount > 0;

  return (
    <div
      role="dialog"
      aria-label={tr(lang, 'picker.dialogLabel')}
      className="ui-dropdown fixed inset-x-3 top-20 z-50 max-h-[82vh] overflow-y-auto rounded-lg border p-3 shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:left-0 sm:mt-1.5 sm:w-[700px] sm:max-w-[92vw]"
      style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border)' }}
    >
      <div className="flex flex-col gap-3 sm:flex-row">
        <div
          className="flex flex-wrap gap-1 border-b pb-2 sm:w-44 sm:shrink-0 sm:flex-col sm:border-r sm:border-b-0 sm:pr-3 sm:pb-0"
          style={{ borderColor: 'var(--border)' }}
        >
          {PRESET_ORDER.map((p) => {
            const supported = isPresetSupported(p.id, bounds);
            const active = draft.preset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                disabled={!supported}
                onClick={() => setDraft(resolvePreset(p.id, bounds))}
                title={!supported ? tr(lang, 'picker.dailyUnavailableHint') : undefined}
                className="ui-control rounded px-2.5 py-1.5 text-left text-xs font-medium"
                style={{
                  backgroundColor: active ? 'var(--bg)' : 'transparent',
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                {tr(lang, p.labelKey)}
              </button>
            );
          })}
        </div>

        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<PickerMode>
              label={tr(lang, 'picker.dialogLabel')}
              value={mode}
              onChange={setMode}
              options={[
                { value: 'days', label: tr(lang, 'picker.mode.days') },
                { value: 'months', label: tr(lang, 'picker.mode.months') },
                { value: 'years', label: tr(lang, 'picker.mode.years') },
              ]}
            />
            {isValid && (
              <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                {formatCivilShort(lang, draft.from)} – {formatCivilShort(lang, draft.to)} (
                {daysCount} {tr(lang, 'picker.daysCount')})
              </span>
            )}
          </div>

          {!bounds.dailyAvailable && mode === 'days' && (
            <p className="text-xs" style={{ color: 'var(--warning)' }}>
              {tr(lang, 'picker.dailyUnavailableHint')}
            </p>
          )}

          {mode === 'days' && (
            <div className="overflow-x-auto">
              <DayPicker
                mode="range"
                timeZone={TZ}
                locale={lang === 'pt-BR' ? ptBR : enUS}
                numberOfMonths={isWide ? 2 : 1}
                fixedWeeks
                {...(isoToTzDate(draft.to || bounds.refDate)
                  ? { defaultMonth: isoToTzDate(draft.to || bounds.refDate)! }
                  : {})}
                {...(minTz ? { startMonth: minTz } : {})}
                {...(maxTz ? { endMonth: maxTz } : {})}
                {...(minTz && maxTz ? { disabled: [{ before: minTz }, { after: maxTz }] } : {})}
                selected={selectedRange}
                onSelect={(range) => {
                  const f = tzDateToIso(range?.from);
                  const t = tzDateToIso(range?.to ?? range?.from);
                  setDraft({ preset: 'custom', from: f, to: t });
                }}
              />
            </div>
          )}

          {mode === 'months' && (
            <MonthGridPicker
              lang={lang}
              bounds={bounds}
              from={draft.from}
              to={draft.to}
              onSelectRange={(f, t, singleMonth) =>
                setDraft({
                  preset: 'custom',
                  from: f,
                  to: t,
                  ...(singleMonth ? { month: singleMonth } : {}),
                })
              }
            />
          )}

          {mode === 'years' && (
            <YearGridPicker
              bounds={bounds}
              from={draft.from}
              to={draft.to}
              onSelectRange={(f, t, singleYear) =>
                setDraft({
                  preset: 'custom',
                  from: f,
                  to: t,
                  ...(singleYear ? { year: singleYear } : {}),
                })
              }
            />
          )}
        </div>
      </div>

      <div
        className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-2.5"
        style={{ borderColor: 'var(--border)' }}
      >
        <button
          type="button"
          onClick={() => setDraft(defaultSelection)}
          className="ui-control rounded border px-2.5 py-1 text-xs"
          style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
        >
          {tr(lang, 'picker.reset')}
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="ui-control rounded border px-3 py-1 text-xs"
            style={{ borderColor: 'var(--border)', color: 'var(--text)' }}
          >
            {tr(lang, 'picker.cancel')}
          </button>
          <button
            type="button"
            disabled={!isValid}
            onClick={() => isValid && onApply(draft)}
            className="ui-control rounded border px-3 py-1 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--accent)',
              borderColor: 'var(--accent)',
              color: '#ffffff',
            }}
          >
            {tr(lang, 'picker.apply')}
          </button>
        </div>
      </div>
    </div>
  );
}
