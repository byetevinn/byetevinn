import { useState } from 'react';
import type { MetricId } from '@byetevinn/contracts';
import { groupEligibility, type GroupMode } from '../../shared/data/metric-groups.js';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import { MetricIcon } from '../../shared/ui/MetricIcon.js';

interface Props {
  lang: Lang;
  options: readonly MetricId[];
  selected: readonly MetricId[];
  mode: GroupMode;
  onSelect: (next: MetricId[]) => void;
  onMode: (mode: GroupMode) => void;
}

/**
 * Optional multi-metric selection (collapsed by default: the single-metric flow is unchanged).
 * Chips are toggle buttons (keyboard: Tab/Space/Enter) with the canonical icon and color.
 */
export function MultiMetricPicker({ lang, options, selected, mode, onSelect, onMode }: Props) {
  const [open, setOpen] = useState(selected.length >= 2);
  const eligibility = groupEligibility(selected);
  const toggle = (id: MetricId): void => {
    if (selected.includes(id)) {
      if (selected.length > 1) onSelect(selected.filter((m) => m !== id));
    } else onSelect([...selected, id]);
  };
  const effective: GroupMode = eligibility.ok ? mode : 'separate';
  const reasonKey = `multi.block.${eligibility.reason ?? 'single'}`;
  return (
    <div className="space-y-2 text-xs" data-testid="multi-metric-picker">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="multi-metric-panel"
        onClick={() => setOpen((v) => !v)}
        className="ui-control ui-press min-h-11 rounded border px-2 py-1 sm:min-h-8"
        style={{ borderColor: 'var(--border)', color: 'var(--text-muted)' }}
      >
        {tr(lang, 'multi.toggle')}
        {selected.length >= 2 ? ` (${selected.length})` : ''}
      </button>
      {open && (
        <div id="multi-metric-panel" className="space-y-2">
          <div role="group" aria-label={tr(lang, 'multi.chips')} className="flex flex-wrap gap-1.5">
            {options.map((id) => {
              const on = selected.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(id)}
                  className="ui-control ui-press inline-flex min-h-11 items-center gap-1.5 rounded-full border px-2.5 py-1 sm:min-h-8"
                  style={{
                    borderColor: on ? 'var(--accent)' : 'var(--border)',
                    color: on ? 'var(--text)' : 'var(--text-muted)',
                    borderWidth: on ? 2 : 1,
                  }}
                >
                  <MetricIcon id={id} className="h-4 w-4 shrink-0" />
                  {metricLabel(lang, id)}
                </button>
              );
            })}
          </div>
          <p style={{ color: 'var(--text-muted)' }}>{tr(lang, 'multi.keepOne')}</p>
          {selected.length >= 2 && (
            <div className="space-y-1">
              <div
                role="radiogroup"
                aria-label={tr(lang, 'multi.mode')}
                aria-describedby="multi-mode-help"
                className="inline-flex gap-1"
              >
                {(['grouped', 'separate'] as const).map((m) => {
                  const disabled = m === 'grouped' && !eligibility.ok;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={effective === m}
                      aria-disabled={disabled}
                      onClick={() => !disabled && onMode(m)}
                      className="ui-control ui-press min-h-11 rounded border px-2 py-1 sm:min-h-8"
                      style={{
                        borderColor: effective === m ? 'var(--accent)' : 'var(--border)',
                        color: disabled ? 'var(--text-muted)' : 'var(--text)',
                        opacity: disabled ? 0.6 : 1,
                      }}
                    >
                      {tr(lang, `multi.${m}`)}
                    </button>
                  );
                })}
              </div>
              <p id="multi-mode-help" style={{ color: 'var(--text-muted)' }}>
                {eligibility.ok ? tr(lang, 'multi.eventsHelp') : tr(lang, reasonKey)}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
