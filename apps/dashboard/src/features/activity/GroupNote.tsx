import type { MetricId } from '@byetevinn/contracts';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import type { GroupMode } from '../../shared/data/metric-groups.js';

interface Props {
  lang: Lang;
  mode: GroupMode;
  /** Components actually summed in the grouped series. */
  included: readonly MetricId[];
  /** Eligible components without any published value: never summed, always listed. */
  unavailable: readonly MetricId[];
}

const names = (lang: Lang, ids: readonly MetricId[]): string =>
  ids.map((id) => metricLabel(lang, id)).join(' + ');

/** States what "Selected events" really contains, so a grouped chart is never taken for something else. */
export function GroupNote({ lang, mode, included, unavailable }: Props) {
  if (mode !== 'grouped' && unavailable.length === 0) return null;
  return (
    <div className="space-y-0.5 text-xs" style={{ color: 'var(--text-muted)' }} role="note">
      {mode === 'grouped' && (
        <p>
          {tr(lang, 'multi.events')} = {names(lang, included)}
        </p>
      )}
      {unavailable.length > 0 && (
        <p>
          {tr(lang, 'multi.notIncluded')}: {names(lang, unavailable).replaceAll(' + ', ', ')}
        </p>
      )}
    </div>
  );
}
