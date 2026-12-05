import type { GroupMode } from '../../shared/data/metric-groups.js';
import { HelpTip } from '../../shared/ui/HelpTip.js';
import { tr, type Lang } from '../../shared/i18n/i18n.js';

interface Props {
  lang: Lang;
  selectedCount: number;
  mode: GroupMode;
  onMode: (mode: GroupMode) => void;
}

/**
 * Grouped / Separate, shown when several metrics are selected. Both modes are always available for
 * any selection: the choice is only how the individual series are drawn (together by scale family,
 * or one chart per metric). Values are never added up.
 */
export function SeriesModeControl({ lang, selectedCount, mode, onMode }: Props) {
  if (selectedCount < 2) return null;
  return (
    <div className="space-y-1 text-xs" data-testid="series-mode">
      <div role="radiogroup" aria-label={tr(lang, 'multi.mode')} className="inline-flex gap-1">
        <HelpTip lang={lang} topic="mode" />
        {(['grouped', 'separate'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => onMode(m)}
            className="ui-control ui-press min-h-11 rounded border px-2 py-1 sm:min-h-8"
            style={{
              borderColor: mode === m ? 'var(--accent)' : 'var(--border)',
              color: 'var(--text)',
            }}
          >
            {tr(lang, `multi.${m}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
