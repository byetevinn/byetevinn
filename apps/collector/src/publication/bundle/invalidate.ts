import { canonicalJson } from '@byetevinn/privacy';
import { BundleError, validateBundle, type Bundle } from './build.js';
import { buildManifest } from './manifest.js';
import { PublicStatusSchema, STATUS_SCHEMA_VERSION, type PublicStatus } from './status.js';

export interface InvalidationInput {
  /** Hash of the snapshot being withdrawn (ties the notice to what consumers may still hold). */
  snapshotSha256: string;
  methodologyVersion: string;
  previousStatus: PublicStatus | null;
  nowIso: string;
}

/**
 * Public withdrawal: the dataset and every image are removed from the branch head and the status
 * says `invalidated`, so consumers (dashboard) stop showing what they loaded. It cannot erase copies
 * already published (Git history, forks, CDN/browser caches, screenshots): it only stops further use.
 * The status carries no reason, no source and no data.
 */
export function buildInvalidationBundle(i: InvalidationInput): Bundle {
  const p = i.previousStatus;
  const status = PublicStatusSchema.parse({
    schemaVersion: STATUS_SCHEMA_VERSION,
    status: 'unavailable',
    timezone: 'America/Sao_Paulo',
    syncIntervalMinutes: 5,
    lastAttemptAt: p?.lastAttemptAt ?? null,
    lastPartialSyncAt: p?.lastPartialSyncAt ?? null,
    lastFullSyncAt: p?.lastFullSyncAt ?? null,
    lastChangeAt: p?.lastChangeAt ?? null,
    lastFullReconcileAt: p?.lastFullReconcileAt ?? null,
    // an already published withdrawal keeps its date: repeating it is a no-op, not a new commit
    lastPublicationAt: p?.invalidated ? p.lastPublicationAt : i.nowIso,
    methodologyVersion: i.methodologyVersion,
    snapshotSha256: i.snapshotSha256,
    invalidated: true,
  });
  const files = new Map<string, string>([
    [
      'data/manifest.json',
      canonicalJson(buildManifest(new Map(), i.snapshotSha256, i.methodologyVersion)) + '\n',
    ],
    ['data/status.json', canonicalJson(status) + '\n'],
  ]);
  validateBundle(files);
  if (!status.invalidated) throw new BundleError('invalidation-not-minimal');
  return { files, snapshotSha256: i.snapshotSha256, status };
}
