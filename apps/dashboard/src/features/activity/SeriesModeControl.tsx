import { groupEligibility, type GroupMode } from '../../shared/data/metric-groups.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import type { MetricId } from '@byetevinn/contracts';

interface Props {
  lang: Lang;
  selected: readonly MetricId[];
  mode: GroupMode;
  /** Eligible components without published values: grouped may still be impossible for this reason. */
  blockedByData: boolean;
  onMode: (mode: GroupMode) => void;
}

/** Grouped/Separate, shown only when several metrics are selected. Never claims grouping that is not active. */
export function SeriesModeControl({ lang, selected, mode, blockedByData, onMode }: Props) {
  if (selected.length < 2) return null;
  const eligibility = groupEligibility(selected);
  const canGroup = eligibility.ok && !blockedByData;
  const effective: GroupMode = canGroup ? mode : 'separate';
  const reason = !eligibility.ok ? eligibility.reason : 'unavailable';
  return (
    <div className="space-y-1 text-xs" data-testid="series-mode">
      <div
        role="radiogroup"
        aria-label={tr(lang, 'multi.mode')}
        aria-describedby="multi-mode-help"
        className="inline-flex gap-1"
      >
        <HelpTip lang={lang} topic="mode" />
        {(['grouped', 'separate'] as const).map((m) => {
          const disabled = m === 'grouped' && !canGroup;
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
        {canGroup ? tr(lang, 'multi.eventsHelp') : tr(lang, `multi.block.${reason ?? 'single'}`)}
      </p>
    </div>
  );
}
