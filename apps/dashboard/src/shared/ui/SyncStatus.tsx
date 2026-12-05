import type { PublicDataset } from '@byetevinn/contracts';
import { describeSync } from '../data/sync-info.js';
import { formatDate, tr, type Lang } from '../i18n/i18n.js';
import { DetailList } from './DetailList.js';
import { InfoTip } from './InfoTip.js';

type State = PublicDataset['sync']['state'];

const GLYPH: Record<State, string> = { ok: '●', partial: '◐', stale: '▲', failed: '▲', never: '○' };

interface SyncStatusProps {
  lang: Lang;
  dataset: PublicDataset;
  /** The latest refresh failed and the cached snapshot is being shown: never reported as up to date. */
  cached?: boolean;
}

/**
 * Compact global synchronization status next to refresh; the timestamps live in a popover where each
 * keeps its own meaning (a partial update or an attempt is never presented as a full sync).
 */
export function SyncStatus({ lang, dataset, cached = false }: SyncStatusProps) {
  const info = describeSync(dataset.sync);
  const state: State = cached && info.state === 'ok' ? 'stale' : info.state;
  const short = tr(lang, `syncstat.short.${state}`);
  const rows = [
    ...info.lines.map((l) => ({ label: tr(lang, l.labelKey), value: formatDate(lang, l.at) })),
    { label: tr(lang, 'syncstat.reference'), value: formatDate(lang, dataset.generatedAt) },
  ];
  return (
    <span className="inline-flex items-center" data-testid="sync-status" data-sync-state={state}>
      <span
        className="inline-flex items-center gap-1 text-xs font-medium"
        style={{ color: state === 'ok' ? 'var(--text-muted)' : 'var(--warning)' }}
      >
        <span aria-hidden="true">{GLYPH[state]}</span>
        <span className="hidden sm:inline">{short}</span>
      </span>
      <InfoTip
        lang={lang}
        id="sync"
        title={tr(lang, 'syncstat.title')}
        short={tr(lang, `sync.${state}`)}
        triggerLabel={`${tr(lang, 'syncstat.title')}: ${short}`}
        body={
          <>
            <DetailList rows={rows} />
            {cached && <p>{tr(lang, 'syncstat.cached')}</p>}
            <p style={{ color: 'var(--text-muted)' }}>{tr(lang, 'syncstat.attempt')}</p>
            <p style={{ color: 'var(--text-muted)' }}>{tr(lang, 'syncstat.timezone')}</p>
          </>
        }
      />
    </span>
  );
}
