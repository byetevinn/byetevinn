import { z } from 'zod';

export const STORAGE_SCHEMA_VERSION = 1;

const Iso = z.iso.datetime();

/** Storage only needs identity and time; the rest of an event is carried untouched. */
export const StoredEventSchema = z.looseObject({
  id: z.string().min(1),
  occurredAt: Iso,
  updatedAt: Iso,
});
export type StoredEvent = z.infer<typeof StoredEventSchema>;

export const GapSchema = z
  .object({ from: z.string(), to: z.string(), reason: z.string() })
  .strict();

export const CheckpointSchema = z
  .object({
    collector: z.string().min(1),
    sourceId: z.string().min(1),
    state: z.enum(['idle', 'running', 'failed', 'complete']),
    lastRunAt: Iso.nullable(),
    lastSuccessAt: Iso.nullable(),
    /** Opaque resume position (pagination cursor or next window start). */
    cursor: z.string().nullable(),
    window: z.object({ from: z.string(), to: z.string() }).strict().nullable(),
    coveredThrough: Iso.nullable(),
    gaps: z.array(GapSchema),
    schemaVersion: z.number().int(),
    methodologyVersion: z.string(),
  })
  .strict();
export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const PartitionSchema = z
  .object({
    schemaVersion: z.number().int(),
    events: z.array(StoredEventSchema),
    /** Removed ids (with removal time) so delayed copies cannot resurrect them. */
    tombstones: z.record(z.string(), Iso),
  })
  .strict();
export type Partition = z.infer<typeof PartitionSchema>;

export const ManifestSchema = z
  .object({
    schemaVersion: z.number().int(),
    methodologyVersion: z.string(),
    generation: z.number().int().nonnegative(),
    updatedAt: Iso,
    partitions: z.record(
      z.string().regex(/^\d{4}-\d{2}$/),
      z
        .object({ sha256: z.string(), count: z.number().int(), generation: z.number().int() })
        .strict(),
    ),
    /** Retention horizon applied so far (`YYYY-MM`), or null. */
    retainedFrom: z.string().nullable(),
  })
  .strict();
export type Manifest = z.infer<typeof ManifestSchema>;

export const CoverageEntrySchema = z
  .object({
    collector: z.string(),
    sourceId: z.string(),
    recordedAt: Iso,
    from: z.string(),
    to: z.string(),
    status: z.enum(['complete', 'partial', 'unavailable']),
  })
  .strict();
export type CoverageEntry = z.infer<typeof CoverageEntrySchema>;

export class StateError extends Error {
  constructor(
    readonly code:
      | 'LOCKED'
      | 'LOCK_LOST'
      | 'STATE_CORRUPT'
      | 'MANIFEST_INVALID'
      | 'SCHEMA_UNSUPPORTED'
      | 'INTEGRITY'
      | 'INVALID_INPUT'
      | 'FENCING_UNSUPPORTED',
    detail = '',
  ) {
    super(`state error [${code}]${detail ? `: ${detail}` : ''}`);
    this.name = 'StateError';
  }
}
