import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { contentHashes, type ContentHashes } from '@byetevinn/metrics';
import { canonical, sha256, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';
import { AnchorError, type Anchor, type AnchorStore } from './anchor.js';

export const APPROVED = 'published/approved.json';
export const HASHES = 'published/hashes.json';
/** Provenance seal (HMAC under a key of the trusted boundary); written only when a key is given. */
export const SEAL = 'published/seal.json';
/** Written with the first publication: its presence makes a missing snapshot a loss, not a beginning. */
export const MARKER = 'published/init.json';

const HexHash = z.string().regex(/^[0-9a-f]{64}$/);
const ContentHashesSchema = z.object({
  metrics: HexHash,
  coverage: HexHash,
  methodology: HexHash,
  authorization: HexHash,
  content: HexHash,
});
export const InitMarkerSchema = z.object({
  version: z.literal(1),
  initializedAt: z.iso.datetime(),
  owner: z.string().min(1),
  methodologyVersion: z.string().min(1),
  authorizationHash: HexHash,
  snapshotHash: HexHash,
  lastPublishedAt: z.iso.datetime(),
  /** Monotonic publication counter; legacy markers without it count as 1. */
  sequence: z.number().int().min(1).default(1),
});
export type InitMarker = z.infer<typeof InitMarkerSchema>;

export class PublishStateError extends Error {
  constructor(
    readonly code:
      | 'previous-state-lost'
      | 'previous-state-invalid'
      | 'previous-state-inconsistent'
      | 'previous-state-rollback'
      | 'bootstrap-required'
      | 'anchor-invalid',
  ) {
    super(`publish state error [${code}]`);
    this.name = 'PublishStateError';
  }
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
export async function readPrevious(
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

export async function readAnchor(store: AnchorStore | undefined): Promise<Anchor | null> {
  if (!store) return null;
  try {
    return await store.read();
  } catch (e) {
    if (e instanceof AnchorError) throw new PublishStateError('anchor-invalid');
    throw e;
  }
}

/**
 * Cross-checks the state against the independent anchor. Losing every published file is
 * indistinguishable from a first run unless something independent remembers: with an anchor the
 * loss is detected; without one, only an explicit bootstrap can authorize the first publication.
 * The anchor may trail the state by one publication (crash after the state commit), never lead it.
 */
export function checkContinuity(
  prior: Awaited<ReturnType<typeof readPrevious>>,
  anchor: Anchor | null,
  bootstrap: boolean,
): void {
  if (prior === null) {
    if (anchor !== null) throw new PublishStateError('previous-state-lost');
    if (!bootstrap) throw new PublishStateError('bootstrap-required');
    return;
  }
  if (anchor === null) return;
  const seq = prior.marker.sequence;
  if (seq < anchor.sequence) throw new PublishStateError('previous-state-rollback');
  if (seq > anchor.sequence + 1) throw new PublishStateError('previous-state-inconsistent');
  if (seq === anchor.sequence && prior.marker.snapshotHash !== anchor.snapshotHash)
    throw new PublishStateError('previous-state-inconsistent');
}
