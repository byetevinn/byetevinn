import { type PublicDataset } from '@byetevinn/contracts';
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
import { canonical, commitFiles, sha256, type StateFs, type TxnFiles } from '@byetevinn/storage';
import { effectivePrevious, readInvalidation } from './disclosure.js';
import { loadDisclosedHistory, readPersistedDisclosureHistory } from './disclosure-history.js';
import { WITHDRAWAL_CONFIRMED } from './withdrawal-confirmation.js';
import { ensureSeal } from './seal.js';
import {
  alignEvidenceToApproved,
  buildCodeVolumeEvidence,
  EVIDENCE_FILE,
  readEvidence,
  type CodeEventRef,
  type PersistedEvidence,
} from './evidence.js';
import { randomBytes } from 'node:crypto';
import type { AnchorStore } from './anchor.js';
import {
  APPROVED,
  HASHES,
  MARKER,
  SEAL,
  checkContinuity,
  readAnchor,
  readPrevious,
  type InitMarker,
} from './state.js';
export { PublishStateError } from './state.js';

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
  activityScope?: PublicDataset['activityScope'];
  localOnly?: boolean;
  allMonths?: boolean;
  allDays?: boolean;
  granularity?: PublicDataset['granularity'];
  policy?: SuppressionPolicy | undefined;
  /** Trusted-boundary key (>= 32 chars) used to seal the approved snapshot; never persisted. */
  sealKey?: string | undefined;
  /**
   * Explicitly authorized first publication. Absence of the published files never authorizes one:
   * without this flag an empty state blocks (it may be a loss, a bad restore or a wrong path).
   */
  bootstrap?: boolean | undefined;
  /** Durable reference outside the state directory (see anchor.ts). */
  anchor?: AnchorStore | undefined;
  codeEvents?: readonly (CodeEventRef & { id: string })[] | undefined;
  dryRun: boolean;
}

export interface PublishResult {
  approved: PublicDataset;
  change: ChangeKind;
  written: boolean;
  hashes: ContentHashes;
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
  const anchor = await readAnchor(i.anchor);
  checkContinuity(prior, anchor, i.bootstrap === true);
  const previous = prior?.dataset ?? null;
  const prevHashes = prior?.hashes ?? null;
  // The gate's history is what was EFFECTIVELY disclosed (or may have been: pending push), never a
  // merely approved candidate. A different authorization/methodology, or an invalidation, invalidates it.
  const [eff, invalidation, prevEvidence, persistedHist, withdrawalReceipt] = await Promise.all([
    effectivePrevious(i.fs),
    readInvalidation(i.fs),
    readEvidence(i.fs),
    readPersistedDisclosureHistory(i.fs),
    i.fs.read(WITHDRAWAL_CONFIRMED),
  ]);
  const hasOrphanHistory =
    eff === null && (persistedHist.history !== null || persistedHist.corrupted);
  const orphanDisclosedHistory = hasOrphanHistory
    ? await loadDisclosedHistory(i.fs, [])
    : undefined;
  const gatePrevious =
    eff === null
      ? hasOrphanHistory || invalidation !== null || withdrawalReceipt !== null
        ? ('invalidated' as const)
        : ('first-publication' as const)
      : invalidation !== null ||
          eff.record.state === 'invalidated' ||
          eff.record.authorizationHash !== authorizationHash(i.fingerprint) ||
          eff.record.methodologyVersion !== i.methodologyVersion
        ? ('invalidated' as const)
        : eff.dataset;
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
  const candidateFor = (changed: boolean) =>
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
        ...(i.activityScope && { activityScope: i.activityScope }),
        ...(i.localOnly && { localOnly: true }),
        ...(i.allMonths && { allMonths: true }),
        ...(i.allDays && { allDays: true }),
        ...(i.granularity && { granularity: i.granularity }),
      },
      i.state,
    ).dataset;
  let lastPersistedEvidence: PersistedEvidence | null = null;
  const run = (changed: boolean): PublicDataset => {
    const candidate = candidateFor(changed);
    const ev = buildCodeVolumeEvidence(candidate, i.state, prevEvidence, i.codeEvents);
    lastPersistedEvidence = ev.persisted;
    const hist = eff?.disclosedHistory ?? orphanDisclosedHistory;
    return publishDataset(
      candidate,
      {
        authorized: i.authorized,
        allowSynthetic: i.synthetic,
        allowLocalOnly: i.localOnly === true,
      },
      {
        previous: gatePrevious,
        ...(i.policy && { policy: i.policy }),
        evidence: {
          ...ev.suppression,
          ...(hist && { disclosedHistory: hist }),
        },
      },
    );
  };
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
  // An open invalidation is closed only by a fresh, newer snapshot: force it even if the content is equal.
  const written = !i.dryRun && (change !== 'none' || invalidation !== null);
  if (written) {
    const marker: InitMarker = {
      version: 1,
      initializedAt: prior?.marker.initializedAt ?? i.nowIso,
      owner: i.owner ?? 'default',
      methodologyVersion: i.methodologyVersion,
      authorizationHash: hashes.authorization,
      snapshotHash: sha256(canonical(approved)),
      lastPublishedAt: i.nowIso,
      sequence: (prior?.marker.sequence ?? 0) + 1,
    };
    const persistedEvidence = lastPersistedEvidence
      ? alignEvidenceToApproved(lastPersistedEvidence, approved, prevEvidence)
      : null;
    const files: TxnFiles = [
      [APPROVED, canonical(approved)],
      [HASHES, canonical(hashes)],
      [MARKER, canonical(marker)],
      ...(persistedEvidence
        ? [[EVIDENCE_FILE, canonical(persistedEvidence)] as [string, string]]
        : []),
    ];
    // A seal of an older snapshot must never survive next to a newer one (fail closed).
    files.push([
      SEAL,
      i.sealKey ? canonical(sealApproved(approved as ApprovedDataset, i.sealKey)) : null,
    ]);
    await commitFiles(i.fs, files);
    // State first, anchor second: a crash in between leaves the anchor one step behind (accepted).
    await i.anchor?.write({
      version: 1,
      installationId: anchor?.installationId ?? randomBytes(16).toString('hex'),
      sequence: marker.sequence,
      snapshotHash: marker.snapshotHash,
      authorizationHash: marker.authorizationHash,
      methodologyVersion: marker.methodologyVersion,
      publishedAt: i.nowIso,
    });
  }
  if (!written && !i.dryRun && i.sealKey) await ensureSeal(i.fs, i.sealKey);
  return { approved, change, written, hashes };
}
