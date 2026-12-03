import type { PublicDataset } from '@byetevinn/contracts';

export interface SyncLine {
  /** i18n key of the label; a partial query is never labelled as a full sync. */
  labelKey: 'sync.lastFull' | 'sync.lastPartial' | 'sync.lastAttempt' | 'sync.lastChange';
  at: string;
}

export interface SyncInfo {
  state: PublicDataset['sync']['state'];
  lines: SyncLine[];
}

/** Every timestamp keeps its own meaning; none is substituted for another. */
export function describeSync(sync: PublicDataset['sync']): SyncInfo {
  const lines: SyncLine[] = [];
  if (sync.lastFullSyncAt) lines.push({ labelKey: 'sync.lastFull', at: sync.lastFullSyncAt });
  if (sync.lastPartialSyncAt)
    lines.push({ labelKey: 'sync.lastPartial', at: sync.lastPartialSyncAt });
  if (sync.lastAttemptAt && sync.lastAttemptAt !== sync.lastFullSyncAt)
    lines.push({ labelKey: 'sync.lastAttempt', at: sync.lastAttemptAt });
  if (sync.lastChangeAt) lines.push({ labelKey: 'sync.lastChange', at: sync.lastChangeAt });
  return { state: sync.state, lines };
}
