import '@daypicker/react/style.css';
import { DayPicker, type DateRange } from '@daypicker/react';
import { enUS } from '@daypicker/react/locale/en-US';
import { ptBR } from '@daypicker/react/locale/pt-BR';
import { useEffect, useRef, useState, type RefObject } from 'react';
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
import { CalendarDays, CalendarRange, CalendarClock } from 'lucide-react';
import { ControlIcon, PRESET_ICONS } from '../control-options.js';
import { SegmentedControl } from '../SegmentedControl.js';
import { usePopoverPlacement } from './popover-placement.js';
import { MonthGridPicker } from './MonthGridPicker.js';
import { YearGridPicker } from './YearGridPicker.js';

interface DateRangePopoverProps {
  lang: Lang;
  bounds: CoverageBounds;
  initial: DateSelection;
  defaultSelection: DateSelection;
  onApply: (next: DateSelection) => void;
  onCancel: () => void;
  anchorRef: RefObject<HTMLElement | null>;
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
  anchorRef,
}: DateRangePopoverProps) {
  const [mode, setMode] = useState<PickerMode>(bounds.dailyAvailable ? 'days' : 'months');
  const [draft, setDraft] = useState<DateSelection>(initial);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => dialogRef.current?.focus({ preventScroll: true }), []);
  const { style: placement, wide: isWide } = usePopoverPlacement(anchorRef);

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
      ref={dialogRef}
      tabIndex={-1}
      data-calendar-popover=""
      aria-label={tr(lang, 'picker.dialogLabel')}
      className="ui-dropdown ui-calendar fixed z-50 flex flex-col rounded-lg border shadow-xl focus:outline-none"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
        ...placement,
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 sm:flex-row">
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
                className="ui-control min-h-11 rounded px-2.5 py-1.5 text-left text-xs font-medium sm:min-h-8"
                style={{
                  backgroundColor: active ? 'var(--bg)' : 'transparent',
                  borderColor: active ? 'var(--accent)' : 'transparent',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  color: active ? 'var(--text)' : 'var(--text-muted)',
                }}
              >
                <span className="inline-flex items-center gap-2">
                  <ControlIcon icon={PRESET_ICONS[p.id]} />
                  {tr(lang, p.labelKey)}
                </span>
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
                {
                  value: 'days',
                  label: tr(lang, 'picker.mode.days'),
                  icon: <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />,
                },
                {
                  value: 'months',
                  label: tr(lang, 'picker.mode.months'),
                  icon: <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />,
                },
                {
                  value: 'years',
                  label: tr(lang, 'picker.mode.years'),
                  icon: <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />,
                },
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
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5"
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
              color: 'var(--on-accent)',
            }}
          >
            {tr(lang, 'picker.apply')}
          </button>
        </div>
      </div>
    </div>
  );
}
