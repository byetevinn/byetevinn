import { createHash } from 'node:crypto';
import { z } from 'zod';

const Hex = z.string().regex(/^[0-9a-f]{64}$/);
export const MANIFEST_SCHEMA_VERSION = '1.0.0' as const;

/**
 * Public manifest of one snapshot: every published file with its hash and size. Integrity only
 * (detects mixed, missing or corrupted files); it is not a signature and proves no provenance.
 * Deterministic: the same inputs give byte-identical output, so an unchanged snapshot never causes a commit.
 */
export const PublicManifestSchema = z
  .object({
    schemaVersion: z.literal(MANIFEST_SCHEMA_VERSION),
    methodologyVersion: z.string(),
    /** Renderer/design version the images were produced with (reuse is only valid for the same one). */
    rendererVersion: z.string().optional(),
    snapshotSha256: Hex,
    files: z.record(
      z.string().regex(/^(data|svg)\/[A-Za-z0-9._-]+$/),
      z.object({ sha256: Hex, bytes: z.number().int().min(0) }).strict(),
    ),
  })
  .strict();
export type PublicManifest = z.infer<typeof PublicManifestSchema>;

export const sha256Hex = (s: string): string => createHash('sha256').update(s).digest('hex');

export function buildManifest(
  files: ReadonlyMap<string, string>,
  snapshotSha256: string,
  methodologyVersion: string,
  rendererVersion?: string,
): PublicManifest {
  const entries = [...files.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  return PublicManifestSchema.parse({
    schemaVersion: MANIFEST_SCHEMA_VERSION,
    methodologyVersion,
    ...(rendererVersion !== undefined && { rendererVersion }),
    snapshotSha256,
    files: Object.fromEntries(
      entries.map(([p, c]) => [p, { sha256: sha256Hex(c), bytes: Buffer.byteLength(c) }]),
    ),
  });
}

export type ManifestProblem =
  'manifest-invalid' | 'missing-file' | 'corrupt-file' | 'unlisted-file';

/** Verifies the files actually present against the manifest (never trusts "it says it exists"). */
export function verifyManifest(
  manifestRaw: string | undefined,
  read: (path: string) => string | undefined,
  present: readonly string[],
): ManifestProblem[] {
  let m: PublicManifest;
  try {
    m = PublicManifestSchema.parse(JSON.parse(manifestRaw ?? ''));
  } catch {
    return ['manifest-invalid'];
  }
  const problems: ManifestProblem[] = [];
  for (const [p, meta] of Object.entries(m.files)) {
    const c = read(p);
    if (c === undefined) problems.push('missing-file');
    else if (sha256Hex(c) !== meta.sha256 || Buffer.byteLength(c) !== meta.bytes)
      problems.push('corrupt-file');
  }
  for (const p of present)
    if (p !== 'data/manifest.json' && p !== 'data/status.json' && !(p in m.files))
      problems.push('unlisted-file');
  return problems;
}
