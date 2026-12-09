import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { PublicDatasetSchema, type PublicDataset } from '../../packages/contracts/src/index.js';
import { contentHashes } from '../../packages/metrics/src/index.js';
import { openStateFs, type StateFs } from '../../packages/storage/src/index.js';
import { readInvalidation } from '../../apps/collector/src/publication/disclosure.js';
import { hasConfirmedWithdrawal } from '../../apps/collector/src/publication/withdrawal-confirmation.js';

export interface PublicationStatus {
  pending: boolean;
  invalidationPending: boolean;
  contentChanged: boolean;
  needsPublish: boolean;
}

function openExistingStateFs(stateDir: string): StateFs | null {
  const root = resolve(stateDir);
  if (existsSync(join(root, 'state.sqlite'))) {
    return openStateFs(root, { BYETEVINN_STATE_BACKEND: 'sqlite' });
  }
  if (existsSync(join(root, 'manifest.json'))) {
    return openStateFs(root, { BYETEVINN_STATE_BACKEND: 'node' });
  }
  return null;
}

function parseJsonStrict(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`publication-state-corrupt:${label}`);
  }
}

/**
 * Inspects `state.sqlite` (or node `manifest.json`) without creating an empty database.
 * Distinguishes open `pending.json`, unconfirmed `invalidation.json` (withdrawal), and semantic
 * content divergence between `approved.json` and `disclosed.json`'s `dataset` (never comparing
 * raw file hashes of dataset vs envelope, and ignoring `status-only` timestamp updates).
 */
export async function inspectPublicationState(stateDir: string): Promise<PublicationStatus> {
  const fs = openExistingStateFs(stateDir);
  if (fs === null) {
    return {
      pending: false,
      invalidationPending: false,
      contentChanged: false,
      needsPublish: false,
    };
  }
  try {
    const [pendingRaw, invRaw, approvedRaw, disclosedRaw] = await Promise.all([
      fs.read('published/pending.json'),
      fs.read('published/invalidation.json'),
      fs.read('published/approved.json'),
      fs.read('published/disclosed.json'),
    ]);
    const pending = pendingRaw !== null;
    if (pendingRaw !== null) parseJsonStrict(pendingRaw, 'pending');
    const invalidation = invRaw !== null ? await readInvalidation(fs) : null;

    const disclosedObj =
      disclosedRaw !== null
        ? (parseJsonStrict(disclosedRaw, 'disclosed') as {
            record?: { state?: unknown };
            dataset?: unknown;
          })
        : null;
    const disclosedState = disclosedObj?.record?.state;
    if (
      disclosedObj !== null &&
      disclosedState !== 'disclosed' &&
      disclosedState !== 'invalidated'
    ) {
      throw new Error('publication-state-corrupt:disclosed-record');
    }

    const invalidationPending = invalidation !== null && !(await hasConfirmedWithdrawal(fs));

    let contentChanged = false;
    if (approvedRaw !== null) {
      const approved = PublicDatasetSchema.safeParse(parseJsonStrict(approvedRaw, 'approved'));
      if (!approved.success) throw new Error('publication-state-corrupt:approved');
      const heldByWithdrawal =
        invalidation !== null &&
        Date.parse(approved.data.generatedAt) <= Date.parse(invalidation.at);
      if (heldByWithdrawal) {
        contentChanged = false;
      } else if (
        disclosedObj === null ||
        disclosedState === 'invalidated' ||
        invalidation !== null
      ) {
        contentChanged = true;
      } else {
        const discDs = PublicDatasetSchema.safeParse(disclosedObj.dataset);
        if (!discDs.success) throw new Error('publication-state-corrupt:disclosed-dataset');
        const hApp = contentHashes(approved.data as PublicDataset, 'fp');
        const hDisc = contentHashes(discDs.data as PublicDataset, 'fp');
        contentChanged = hApp.content !== hDisc.content || hApp.methodology !== hDisc.methodology;
      }
    }

    return {
      pending,
      invalidationPending,
      contentChanged,
      needsPublish: pending || invalidationPending || contentChanged,
    };
  } finally {
    await fs.close?.();
  }
}

export async function hasPendingPublication(stateDir: string): Promise<boolean> {
  return (await inspectPublicationState(stateDir)).needsPublish;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { 'state-dir': { type: 'string' } } });
  if (!values['state-dir']) {
    console.error('pending-publish: --state-dir is required');
    process.exit(64);
  }
  try {
    const status = await inspectPublicationState(values['state-dir']);
    console.log(JSON.stringify(status));
  } catch (e: unknown) {
    console.error(e instanceof Error ? e.message : 'publication-state-corrupt');
    process.exit(1);
  }
}
