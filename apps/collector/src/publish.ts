import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import {
  buildFrom,
  classifyChange,
  contentHashes,
  invalidatesPrevious,
  type ChangeKind,
  type ContentHashes,
  type Coverage,
  type DayState,
} from '@byetevinn/metrics';
import { publishDataset, type SuppressionPolicy } from '@byetevinn/privacy';
import { canonical, type StateFs } from '@byetevinn/storage';

const APPROVED = 'published/approved.json';
const HASHES = 'published/hashes.json';

export interface PublishInput {
  fs: StateFs;
  state: DayState;
  coverage: Coverage[];
  nowIso: string;
  methodologyVersion: string;
  fingerprint: string;
  authorized: boolean;
  synthetic: boolean;
  languages: PublicDataset['languages'];
  /**
   * Outcome of THIS run: `full` only when every collector finished without gaps; `partial` when some
   * finished; `failed` when none did; `none` when no collector ran. Only sync runs touch the sync
   * stamps; a full reconciliation sets its own stamp.
   */
  sync: {
    outcome: 'full' | 'partial' | 'failed' | 'none';
    mode: 'sync' | 'backfill' | 'reconcile';
    reconcileFull: boolean;
  };
  dataScope?: PublicDataset['dataScope'];
  granularity?: PublicDataset['granularity'];
  policy?: SuppressionPolicy | undefined;
  dryRun: boolean;
}

export interface PublishResult {
  approved: PublicDataset;
  change: ChangeKind;
  written: boolean;
  hashes: ContentHashes;
}

async function readJson(fs: StateFs, path: string): Promise<unknown | null> {
  const raw = await fs.read(path);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('published state unreadable'); // fail closed: never fall back to "first publication"
  }
}

/**
 * candidate -> contract validation -> privacy gate -> approved. The previous approved snapshot
 * feeds the gate (deferred disclosure); an unreadable one blocks instead of being ignored.
 * Nothing is rewritten when the effective content did not change, and a dry run never writes.
 */
export async function approveAndStore(i: PublishInput): Promise<PublishResult> {
  const previousRaw = await readJson(i.fs, APPROVED);
  const previous = previousRaw === null ? null : PublicDatasetSchema.parse(previousRaw);
  const prevHashes = (await readJson(i.fs, HASHES)) as ContentHashes | null;
  const prev = previous?.sync;
  const syncRun = i.sync.mode === 'sync' && i.sync.outcome !== 'none';
  const lastAttemptAt = syncRun ? i.nowIso : (prev?.lastAttemptAt ?? null);
  const lastFullSyncAt =
    syncRun && i.sync.outcome === 'full' ? i.nowIso : (prev?.lastFullSyncAt ?? null);
  const lastPartialSyncAt =
    syncRun && i.sync.outcome === 'partial' ? i.nowIso : (prev?.lastPartialSyncAt ?? null);
  const lastFullReconcileAt =
    i.sync.reconcileFull && lastFullSyncAt !== null
      ? i.nowIso
      : (prev?.lastFullReconcileAt ?? null);
  const state: PublicDataset['sync']['state'] = !syncRun
    ? (prev?.state ?? 'never')
    : i.sync.outcome === 'full'
      ? 'ok'
      : i.sync.outcome === 'partial'
        ? 'partial'
        : 'failed';
  const lastChangeAt = prev?.lastChangeAt ?? null;
  // A change is only ever observed by a sync that (at least partly) succeeded; never dated after it.
  const lastSyncAt =
    [lastFullSyncAt, lastPartialSyncAt]
      .filter((x): x is string => x !== null)
      .sort()
      .at(-1) ?? null;
  const sync = (changeAt: string | null): PublicDataset['sync'] => ({
    state,
    lastAttemptAt,
    lastPartialSyncAt,
    lastFullSyncAt,
    lastChangeAt: changeAt === null ? null : lastSyncAt,
    lastFullReconcileAt,
  });
  const input = (changeAt: string | null) => ({
    events: [],
    disclosed: new Set<string>(),
    coverage: i.coverage,
    generatedAt: i.nowIso,
    methodologyVersion: i.methodologyVersion,
    sync: sync(changeAt),
    languages: i.languages,
    synthetic: i.synthetic,
    ...(i.dataScope && { dataScope: i.dataScope }),
    ...(i.granularity && { granularity: i.granularity }),
  });
  const run = (changeAt: string | null): PublicDataset =>
    publishDataset(
      buildFrom(input(changeAt), i.state).dataset,
      { authorized: i.authorized, allowSynthetic: i.synthetic },
      { previous: previous ?? 'first-publication', ...(i.policy && { policy: i.policy }) },
    );
  const provisional = run(lastChangeAt);
  const hashes = contentHashes(provisional, i.fingerprint);
  const change = classifyChange(
    prevHashes,
    hashes,
    // Any change of the sync stamps is a status-only change: only the status file is refreshed.
    previous ? JSON.stringify({ ...previous.sync, lastChangeAt: null }) : '',
    JSON.stringify({ ...provisional.sync, lastChangeAt: null }),
  );
  const changed = change !== 'none' && change !== 'status-only';
  // A change is only observed by a successful sync, so it can never be dated after it.
  const approved = changed ? run(i.nowIso) : provisional;
  const written = !i.dryRun && change !== 'none';
  if (written) {
    if (invalidatesPrevious(change)) await i.fs.remove(APPROVED);
    await i.fs.writeAtomic(APPROVED, canonical(approved));
    await i.fs.writeAtomic(HASHES, canonical(hashes));
  }
  return { approved, change, written, hashes };
}
