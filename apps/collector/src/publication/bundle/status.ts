import type { PublicDataset } from '@byetevinn/contracts';
import { z } from 'zod';

const Ts = z.iso.datetime().nullable();
const Hex = z.string().regex(/^[0-9a-f]{64}$/);

export const STATUS_SCHEMA_VERSION = '1.0.0' as const;

/**
 * Public status (`data/status.json`). Field names follow the dataset `sync` block of contract 3.0.0
 * (no redundant duplicates); only the publication facts are added. Sanitized: states carry no
 * failure reason and no source identity. UTC here, America/Sao_Paulo only at presentation.
 */
export const PublicStatusSchema = z
  .object({
    schemaVersion: z.literal(STATUS_SCHEMA_VERSION),
    status: z.enum(['ok', 'partial', 'stale', 'failed', 'blocked', 'unavailable', 'never']),
    timezone: z.literal('America/Sao_Paulo'),
    /** Nominal target, not a guarantee: GitHub Actions may delay or skip scheduled runs. */
    syncIntervalMinutes: z.literal(5),
    lastAttemptAt: Ts,
    lastPartialSyncAt: Ts,
    lastFullSyncAt: Ts,
    lastChangeAt: Ts,
    lastFullReconcileAt: Ts,
    /** Last time published CONTENT changed (never the time of an unchanged run). */
    lastPublicationAt: Ts,
    methodologyVersion: z.string(),
    /** SHA-256 of the canonical dataset this status belongs to (ties status to manifest/dataset). */
    snapshotSha256: Hex,
    /** True when the snapshot was invalidated: consumers must stop showing the previous one. */
    invalidated: z.boolean(),
  })
  .strict();

export type PublicStatus = z.infer<typeof PublicStatusSchema>;

export function buildStatus(
  dataset: PublicDataset,
  snapshotSha256: string,
  lastPublicationAt: string | null,
  override: Partial<Pick<PublicStatus, 'status' | 'invalidated'>> = {},
): PublicStatus {
  const s = dataset.sync;
  return PublicStatusSchema.parse({
    schemaVersion: STATUS_SCHEMA_VERSION,
    status: s.state,
    timezone: dataset.displayTimezone,
    syncIntervalMinutes: 5,
    lastAttemptAt: s.lastAttemptAt,
    lastPartialSyncAt: s.lastPartialSyncAt,
    lastFullSyncAt: s.lastFullSyncAt,
    lastChangeAt: s.lastChangeAt,
    lastFullReconcileAt: s.lastFullReconcileAt,
    lastPublicationAt,
    methodologyVersion: dataset.methodologyVersion,
    snapshotSha256,
    invalidated: false,
    ...override,
  });
}
