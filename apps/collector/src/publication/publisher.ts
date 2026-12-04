import { loadSealedDataset } from '@byetevinn/privacy';
import { withStateLock, type StateFs } from '@byetevinn/storage';
import { APPROVED, SEAL } from './state.js';
import {
  confirmDisclosure,
  confirmInvalidated,
  readDisclosure,
  readInvalidation,
  readPending,
} from './disclosure.js';
import { buildPublicBundle, validateBundle, type Bundle } from './bundle/build.js';
import {
  assertOrigin,
  assertPublishBranch,
  publishBundle,
  readRemoteFiles,
  remoteHead,
  resetToRemote,
  sameFiles,
} from './bundle/git-publish.js';
import { reuseFromRemote } from './bundle/reuse.js';
import { buildInvalidationBundle } from './bundle/invalidate.js';
import { sha256Hex } from './bundle/manifest.js';
import { assertIntentMatches, beginIntent, IntentError } from './intent.js';
import { PublicStatusSchema, type PublicStatus } from './bundle/status.js';

export type PublisherResult =
  | { status: 'published' | 'recovered' | 'invalidated'; commit: string }
  | { status: 'unchanged' }
  | { status: 'pending' }
  | { status: 'dry-run'; changed: string[]; removed: string[] }
  | { status: 'rejected'; reason: 'conflict' | 'refused' }
  | { status: 'stale-base' };

export interface PublisherOptions {
  fs: StateFs;
  repoDir: string;
  branch: string;
  sealKey: string;
  /** `owner/name` the working copy's origin must be (required for real runs by the CLI). */
  expectedRepo?: string;
  /** Business timestamp of the run (recorded in the state). NOT used for the lease. */
  nowIso: string;
  /** Lease clock (real time by default; injectable in tests). Must not be the constant `nowIso`. */
  leaseNow?: () => number;
  dryRun: boolean;
  /** `begin`: only the durable intent; `push`: resume from an intent; `all`: both (default). */
  phase?: 'begin' | 'push' | 'all';
  /** Re-validated attempts after a recoverable conflict (the remote moved). */
  maxAttempts?: number;
}

const IDENTITY = {
  name: 'byetevinn-publisher',
  email: 'byetevinn-publisher@users.noreply.github.com',
};

export { IntentError as PublisherError } from './intent.js';

const statusOf = (files: ReadonlyMap<string, string>): PublicStatus | null => {
  const raw = files.get('data/status.json');
  if (raw === undefined) return null;
  try {
    const r = PublicStatusSchema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
};

async function loadApproved(fs: StateFs, key: string) {
  const [raw, seal] = await Promise.all([fs.read(APPROVED), fs.read(SEAL)]);
  if (raw === null) return null;
  // Provenance first: schema, sensitive-content scan, digest and HMAC with the trusted key.
  return loadSealedDataset(JSON.parse(raw), JSON.parse(seal ?? 'null'), key);
}

/**
 * Publication as a recoverable two-store transition (private state / public branch; no atomicity is
 * assumed): (1) durable intent in private state, (2) push, (3) verify what the remote HOLDS,
 * (4) only then record the disclosure. Any step may fail or the process may die:
 *  - push failed            -> intent stays; the next run sees the remote lacks it and pushes again;
 *  - push ok, record lost   -> the next run sees the remote already holds exactly this bundle and records it.
 * Recoverable conflicts (remote moved) re-sync, rebuild and re-validate, a limited number of times.
 */
export async function runPublisher(o: PublisherOptions): Promise<PublisherResult> {
  if (o.dryRun) return execute(o, o.fs);
  return withStateLock(o.fs, 'publisher', o.leaseNow ?? Date.now, (fs) => execute(o, fs));
}

async function execute(o: PublisherOptions, fs: StateFs): Promise<PublisherResult> {
  assertPublishBranch(o.branch);
  if (o.expectedRepo) assertOrigin(o.repoDir, o.expectedRepo);
  const approved = await loadApproved(fs, o.sealKey);
  const inv = await readInvalidation(fs);
  const disclosed = await readDisclosure(fs);
  // An invalidation holds until a snapshot gated AFTER it exists; only then data may flow again.
  const withdraw =
    inv !== null && (approved === null || Date.parse(approved.generatedAt) <= Date.parse(inv.at));
  if (!withdraw && approved === null) throw new IntentError('no-approved');
  if (withdraw && disclosed === null && !approved) return { status: 'unchanged' }; // nothing was ever disclosed: nothing to withdraw

  const attempts = o.maxAttempts ?? 3;
  let last: PublisherResult = { status: 'stale-base' };
  for (let n = 0; n < attempts; n++) {
    const remote = readRemoteFiles(o.repoDir, o.branch);
    const bundle = withdraw
      ? buildInvalidationBundle({
          snapshotSha256: disclosed?.record.snapshotSha256 ?? '0'.repeat(64),
          methodologyVersion:
            disclosed?.record.methodologyVersion ?? approved?.methodologyVersion ?? 'm1',
          previousStatus: statusOf(remote),
          nowIso: o.nowIso,
        })
      : buildPublicBundle({
          approved,
          nowIso: o.nowIso,
          previousStatus: statusOf(remote),
          previousSnapshotSha256: statusOf(remote)?.snapshotSha256 ?? null,
          ...(reuseFromRemote(remote) && { reuse: reuseFromRemote(remote)! }),
        });
    validateBundle(bundle.files);
    const done = await alreadyPublic(o, fs, bundle, remote, withdraw, approved);
    if (done) return done;
    if (o.dryRun) {
      const r = publishBundle(publishArgs(o, bundle, true));
      return r.status === 'dry-run' ? r : { status: 'unchanged' };
    }
    if (!withdraw) {
      // `push` resumes the persisted intent: the FIRST attempt must match it exactly. Any other
      // case (begin/all, or a bundle rebuilt after a conflict) persists a new intent before pushing.
      const resume = o.phase === 'push' && n === 0;
      if (!resume) await beginIntent(fs, bundle, approved!, o.nowIso);
      await assertIntentMatches(fs, bundle, approved!);
    }
    if (o.phase === 'begin') return { status: 'pending' };

    const r = publishBundle(publishArgs(o, bundle, false));
    if (r.status === 'published') {
      // Success = the remote holds exactly this bundle; only then is the disclosure recorded.
      if (!sameFiles(readRemoteFiles(o.repoDir, o.branch), bundle.files))
        return { status: 'rejected', reason: 'conflict' };
      const commit = remoteHead(o.repoDir, o.branch);
      if (withdraw) await confirmInvalidated(fs, commit, o.nowIso);
      else await confirmDisclosure(fs, commit, o.nowIso, manifestOf(bundle));
      return { status: withdraw ? 'invalidated' : 'published', commit };
    }
    if (r.status === 'unchanged') return { status: 'unchanged' };
    last = r.status === 'rejected' ? r : { status: 'stale-base' };
    if (r.status === 'rejected' && r.reason === 'refused') return last;
    resetToRemote(o.repoDir, o.branch); // conflict: re-sync, then rebuild and re-validate
  }
  return last;
}

const publishArgs = (o: PublisherOptions, b: Bundle, dryRun: boolean) => ({
  repoDir: o.repoDir,
  branch: o.branch,
  files: b.files,
  message: `chore(data): publicar snapshot ${b.snapshotSha256.slice(0, 12)}`,
  identity: IDENTITY,
  dryRun,
});

/** The remote already holds this exact bundle: nothing to push; just make sure the disclosure is recorded. */
async function alreadyPublic(
  o: PublisherOptions,
  fs: StateFs,
  bundle: Bundle,
  remote: ReadonlyMap<string, string>,
  withdraw: boolean,
  approved: Awaited<ReturnType<typeof loadApproved>>,
): Promise<PublisherResult | null> {
  if (!sameFiles(remote, bundle.files)) return null;
  const rec = (await readDisclosure(fs))?.record;
  const manifest = sha256Hex(bundle.files.get('data/manifest.json')!);
  const recorded = withdraw
    ? rec?.state === 'invalidated'
    : rec?.state === 'disclosed' && rec.manifestSha256 === manifest;
  if (recorded) return { status: 'unchanged' };
  if (o.dryRun) return { status: 'unchanged' };
  // Push succeeded earlier but the private record was lost: recover it from what the remote holds.
  const commit = remoteHead(o.repoDir, o.branch);
  if (withdraw) await confirmInvalidated(fs, commit, o.nowIso);
  else {
    // Evidence = the remote holds exactly this bundle, built from the verified approved snapshot.
    if ((await readPending(fs))?.record.manifestSha256 !== manifest)
      await beginIntent(fs, bundle, approved!, o.nowIso);
    await assertIntentMatches(fs, bundle, approved!);
    await confirmDisclosure(fs, commit, o.nowIso, manifest);
  }
  return { status: 'recovered', commit };
}

const manifestOf = (b: Bundle): string => sha256Hex(b.files.get('data/manifest.json')!);
