import type { PublicDataset } from '@byetevinn/contracts';
import { canonicalJson } from '@byetevinn/privacy';
import type { StateFs } from '@byetevinn/storage';
import { readPrevious } from './state.js';
import { beginPublication, readPending, type DisclosureEntry } from './disclosure.js';
import type { Bundle } from './bundle/build.js';
import { sha256Hex } from './bundle/manifest.js';

export class IntentError extends Error {
  constructor(readonly code: 'no-approved' | 'no-intent' | 'intent-mismatch') {
    super(`publisher error [${code}]`);
    this.name = 'PublisherError';
  }
}

/** Everything that binds a durable intent to ONE bundle (never just "a pending exists"). */
async function describe(
  fs: StateFs,
  bundle: Bundle,
  dataset: PublicDataset,
): Promise<Omit<DisclosureEntry['record'], 'commit' | 'state'>> {
  const prior = await readPrevious(fs);
  if (!prior) throw new IntentError('no-approved');
  // The approved snapshot on disk must be the one the bundle was built from.
  if (canonicalJson(prior.dataset) !== canonicalJson(dataset))
    throw new IntentError('intent-mismatch');
  return {
    version: 1,
    sequence: prior.marker.sequence,
    snapshotSha256: bundle.snapshotSha256,
    manifestSha256: sha256Hex(bundle.files.get('data/manifest.json')!),
    authorizationHash: prior.hashes.authorization,
    methodologyVersion: bundle.status.methodologyVersion,
    at: '',
  };
}

/** Persists the intent for this exact bundle BEFORE any push (a different unconfirmed one is archived). */
export async function beginIntent(
  fs: StateFs,
  bundle: Bundle,
  dataset: PublicDataset,
  nowIso: string,
): Promise<void> {
  const record = { ...(await describe(fs, bundle, dataset)), at: nowIso };
  await beginPublication(fs, { record, dataset });
}

/** True only when the durable intent is exactly this bundle, snapshot, sequence, authorization, methodology and dataset. */
export async function assertIntentMatches(
  fs: StateFs,
  bundle: Bundle,
  dataset: PublicDataset,
): Promise<void> {
  const pending = await readPending(fs);
  if (pending === null) throw new IntentError('no-intent');
  const want = await describe(fs, bundle, dataset);
  const have = pending.record;
  const same =
    have.sequence === want.sequence &&
    have.snapshotSha256 === want.snapshotSha256 &&
    have.manifestSha256 === want.manifestSha256 &&
    have.authorizationHash === want.authorizationHash &&
    have.methodologyVersion === want.methodologyVersion &&
    canonicalJson(pending.dataset) === canonicalJson(dataset);
  if (!same) throw new IntentError('intent-mismatch');
}
