import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import {
  buildFrom,
  classifyChange,
  contentHashes,
  authorizationHash,
  type ChangeKind,
  type ContentHashes,
  type Coverage,
  type DayState,
} from '@byetevinn/metrics';
import {
  publishDataset,
  sealApproved,
  type ApprovedDataset,
  type SuppressionPolicy,
} from '@byetevinn/privacy';
import { canonical, commitFiles, sha256, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';

const APPROVED = 'published/approved.json';
const HASHES = 'published/hashes.json';
/** Provenance seal (HMAC under a key of the trusted boundary); written only when a key is given. */
const SEAL = 'published/seal.json';
/** Written with the first publication: its presence makes a missing snapshot a loss, not a beginning. */
const MARKER = 'published/init.json';

const HexHash = z.string().regex(/^[0-9a-f]{64}$/);
const ContentHashesSchema = z.object({
  metrics: HexHash,
  coverage: HexHash,
  methodology: HexHash,
  authorization: HexHash,
  content: HexHash,
});
const InitMarkerSchema = z.object({
  version: z.literal(1),
  initializedAt: z.iso.datetime(),
  owner: z.string().min(1),
  methodologyVersion: z.string().min(1),
  authorizationHash: HexHash,
  snapshotHash: HexHash,
  lastPublishedAt: z.iso.datetime(),
});
type InitMarker = z.infer<typeof InitMarkerSchema>;

export class PublishStateError extends Error {
  constructor(
    readonly code: 'previous-state-lost' | 'previous-state-invalid' | 'previous-state-inconsistent',
  ) {
    super(`publish state error [${code}]`);
    this.name = 'PublishStateError';
  }
}

export interface PublishInput {
  fs: StateFs;
  state: DayState;
  coverage: Coverage[];
  nowIso: string;
  owner?: string;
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
  /** Trusted-boundary key (>= 32 chars) used to seal the approved snapshot; never persisted. */
  sealKey?: string | undefined;
  dryRun: boolean;
}

export interface PublishResult {
  approved: PublicDataset;
  change: ChangeKind;
  written: boolean;
  hashes: ContentHashes;
}

async function readRaw(fs: StateFs, path: string): Promise<string | null> {
  return fs.read(path);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new PublishStateError('previous-state-invalid');
  }
}

/**
 * First publication is legitimate only when nothing was ever published (no snapshot, hashes or
 * marker). A marker or hashes without a readable snapshot is a loss; a snapshot whose hashes do not
 * match its content, or without its marker, is inconsistent. Both block: they are never "first".
 */
async function readPrevious(
  fs: StateFs,
): Promise<{ dataset: PublicDataset; hashes: ContentHashes; marker: InitMarker } | null> {
  const [raw, hashesRaw, markerRaw] = await Promise.all([
    readRaw(fs, APPROVED),
    readRaw(fs, HASHES),
    readRaw(fs, MARKER),
  ]);
  if (raw === null && hashesRaw === null && markerRaw === null) return null;
  if (raw === null) throw new PublishStateError('previous-state-lost');
  if (hashesRaw === null || markerRaw === null)
    throw new PublishStateError('previous-state-inconsistent');
  const parsed = PublicDatasetSchema.safeParse(parseJson(raw));
  if (!parsed.success) throw new PublishStateError('previous-state-invalid');
  const hashesParsed = ContentHashesSchema.safeParse(parseJson(hashesRaw));
  if (!hashesParsed.success) throw new PublishStateError('previous-state-invalid');
  const markerParsed = InitMarkerSchema.safeParse(parseJson(markerRaw));
  if (!markerParsed.success) throw new PublishStateError('previous-state-invalid');
  const hashes = hashesParsed.data;
  const marker = markerParsed.data;
  const again = contentHashes(parsed.data, '-');
  if (
    hashes.metrics !== again.metrics ||
    hashes.coverage !== again.coverage ||
    hashes.methodology !== again.methodology ||
    marker.methodologyVersion !== parsed.data.methodologyVersion ||
    marker.authorizationHash !== hashes.authorization ||
    marker.snapshotHash !== sha256(canonical(parsed.data))
  )
    throw new PublishStateError('previous-state-inconsistent');
  return { dataset: parsed.data, hashes, marker };
}

/**
 * candidate -> contract validation -> privacy gate -> approved. The previous snapshot feeds the gate
 * (deferred disclosure) only while the authorization and methodology are unchanged; otherwise it is
 * `invalidated` (never treated as absent and never republished). Snapshot, hashes and marker are
 * committed together (journaled), so a crash cannot leave a mixed publication. Nothing is rewritten
 * when the content did not change, and a dry run never writes. Content already published publicly
 * cannot be recalled by any of this.
 */
export async function approveAndStore(i: PublishInput): Promise<PublishResult> {
  const prior = await readPrevious(i.fs);
  const previous = prior?.dataset ?? null;
  const prevHashes = prior?.hashes ?? null;
  const authChanged =
    prevHashes !== null && prevHashes.authorization !== authorizationHash(i.fingerprint);
  const methodChanged = previous !== null && previous.methodologyVersion !== i.methodologyVersion;
  const gatePrevious =
    previous === null
      ? ('first-publication' as const)
      : authChanged || methodChanged
        ? ('invalidated' as const)
        : previous;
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
  const lastSyncAt =
    [lastFullSyncAt, lastPartialSyncAt]
      .filter((x): x is string => x !== null)
      .sort()
      .at(-1) ?? null;
  // A change is only observed by a sync that (at least partly) succeeded; never dated after it.
  const sync = (changed: boolean): PublicDataset['sync'] => ({
    state,
    lastAttemptAt,
    lastPartialSyncAt,
    lastFullSyncAt,
    lastChangeAt: changed ? lastSyncAt : (prev?.lastChangeAt ?? null),
    lastFullReconcileAt,
  });
  const run = (changed: boolean): PublicDataset =>
    publishDataset(
      buildFrom(
        {
          events: [],
          disclosed: new Set<string>(),
          coverage: i.coverage,
          generatedAt: i.nowIso,
          methodologyVersion: i.methodologyVersion,
          sync: sync(changed),
          languages: i.languages,
          synthetic: i.synthetic,
          ...(i.dataScope && { dataScope: i.dataScope }),
          ...(i.granularity && { granularity: i.granularity }),
        },
        i.state,
      ).dataset,
      { authorized: i.authorized, allowSynthetic: i.synthetic },
      { previous: gatePrevious, ...(i.policy && { policy: i.policy }) },
    );
  const provisional = run(false);
  const hashes = contentHashes(provisional, i.fingerprint);
  const change = classifyChange(
    prevHashes,
    hashes,
    // Any change of the sync stamps is a status-only change: only the status file is refreshed.
    previous ? JSON.stringify({ ...previous.sync, lastChangeAt: null }) : '',
    JSON.stringify({ ...provisional.sync, lastChangeAt: null }),
  );
  const changed = change !== 'none' && change !== 'status-only';
  const approved = changed ? run(true) : provisional;
  const written = !i.dryRun && change !== 'none';
  if (written) {
    const marker: InitMarker = {
      version: 1,
      initializedAt: prior?.marker.initializedAt ?? i.nowIso,
      owner: i.owner ?? 'default',
      methodologyVersion: i.methodologyVersion,
      authorizationHash: hashes.authorization,
      snapshotHash: sha256(canonical(approved)),
      lastPublishedAt: i.nowIso,
    };
    const files: Array<[string, string]> = [
      [APPROVED, canonical(approved)],
      [HASHES, canonical(hashes)],
      [MARKER, canonical(marker)],
    ];
    if (i.sealKey)
      files.push([SEAL, canonical(sealApproved(approved as ApprovedDataset, i.sealKey))]);
    await commitFiles(i.fs, files);
  }
  return { approved, change, written, hashes };
}
