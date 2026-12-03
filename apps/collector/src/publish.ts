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
  sync: {
    state: PublicDataset['sync']['state'];
    lastSuccessfulSyncAt: string | null;
    lastReconcileAt: string | null;
  };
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
  const lastChangeAt = previous?.sync.lastChangeAt ?? null;
  const lastSuccessfulSyncAt =
    i.sync.lastSuccessfulSyncAt ?? previous?.sync.lastSuccessfulSyncAt ?? null;
  const sync = (changeAt: string | null): PublicDataset['sync'] => ({
    // ok/degraded require a successful sync; with none ever, only never/failed are coherent.
    state:
      lastSuccessfulSyncAt === null
        ? i.sync.state === 'failed'
          ? 'failed'
          : 'never'
        : i.sync.state,
    lastSuccessfulSyncAt,
    lastChangeAt: changeAt,
    lastReconcileAt: i.sync.lastReconcileAt ?? previous?.sync.lastReconcileAt ?? null,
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
    previous?.sync.state ?? '',
    provisional.sync.state,
  );
  const changed = change !== 'none' && change !== 'status-only';
  // A change is only observed by a successful sync, so it can never be dated after it.
  const approved = changed ? run(lastSuccessfulSyncAt) : provisional;
  const written = !i.dryRun && change !== 'none';
  if (written) {
    if (invalidatesPrevious(change)) await i.fs.remove(APPROVED);
    await i.fs.writeAtomic(APPROVED, canonical(approved));
    await i.fs.writeAtomic(HASHES, canonical(hashes));
  }
  return { approved, change, written, hashes };
}
