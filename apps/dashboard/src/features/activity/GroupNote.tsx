import type { MetricId } from '@byetevinn/contracts';
import { metricLabel, tr, type Lang } from '../../shared/i18n/i18n.js';
import type { GroupMode } from '../../shared/data/metric-groups.js';

interface Props {
  lang: Lang;
  mode: GroupMode;
  /** Metrics with no published value at all: still listed and drawn (as "n/a"), never dropped. */
  unavailable: readonly MetricId[];
}

/** Says what the chart layout means: series drawn together by scale family, nothing added up. */
export function GroupNote({ lang, mode, unavailable }: Props) {
  return (
    <div className="space-y-0.5 text-xs" style={{ color: 'var(--text-muted)' }} role="note">
      <p>{tr(lang, mode === 'grouped' ? 'multi.groupedNote' : 'multi.separateNote')}</p>
      {unavailable.length > 0 && (
        <p>
          {tr(lang, 'multi.noData')}: {unavailable.map((id) => metricLabel(lang, id)).join(', ')}
        </p>
      )}
    </div>
  );
}
