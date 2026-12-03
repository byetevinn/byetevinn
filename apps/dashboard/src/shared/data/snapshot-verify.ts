import { z } from 'zod';

const Hex = z.string().regex(/^[0-9a-f]{64}$/);

/** Browser-side view of the public manifest (`data/manifest.json`, integrity only). */
const ManifestSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    snapshotSha256: Hex,
    files: z.record(z.string(), z.object({ sha256: Hex, bytes: z.number().int().min(0) })),
  })
  .passthrough();

/** Browser-side view of the public status (`data/status.json`). */
export const StatusViewSchema = z
  .object({
    schemaVersion: z.literal('1.0.0'),
    snapshotSha256: Hex,
    invalidated: z.boolean(),
  })
  .passthrough();

export async function sha256Text(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export type SnapshotVerdict =
  { ok: true } | { ok: false; code: 'MANIFEST_INVALID' | 'SNAPSHOT_MISMATCH' | 'STATUS_MISMATCH' };

/**
 * Checks that dataset bytes, manifest and status describe the SAME snapshot. A mismatch means the
 * reader got a mixture (stale CDN/cache, publication in progress) and must not render it. This is
 * integrity against accidental mixing, not proof of origin.
 */
export async function verifySnapshot(
  datasetText: string,
  manifestRaw: unknown,
  statusRaw: unknown | undefined,
): Promise<SnapshotVerdict> {
  const manifest = ManifestSchema.safeParse(manifestRaw);
  if (!manifest.success) return { ok: false, code: 'MANIFEST_INVALID' };
  const actual = await sha256Text(datasetText);
  const listed = manifest.data.files['data/approved.json'];
  if (!listed || listed.sha256 !== actual || manifest.data.snapshotSha256 !== actual)
    return { ok: false, code: 'SNAPSHOT_MISMATCH' };
  if (statusRaw !== undefined) {
    const status = StatusViewSchema.safeParse(statusRaw);
    if (!status.success || status.data.snapshotSha256 !== actual)
      return { ok: false, code: 'STATUS_MISMATCH' };
  }
  return { ok: true };
}
