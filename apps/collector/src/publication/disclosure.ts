import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { canonical, commitFiles, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';

/**
 * Lifecycle of a snapshot, kept in PRIVATE state (the public repository and the private state are
 * different stores: nothing here assumes an atomic step across them):
 *
 *   candidate (gate input) -> approved (`approved.json`, internal) -> pending (`pending.json`, written
 *   BEFORE the push) -> disclosed (`disclosed.json`, written only after the remote content was
 *   verified) ; `invalidation.json` marks that what is public must be withdrawn/blocked.
 *
 * The privacy gate takes its "previous" from DISCLOSURES (and from a pending intent, conservatively,
 * because a push may have succeeded without the private update): what was never public cannot have
 * been inferred from.
 */
export const DISCLOSED = 'published/disclosed.json';
export const PENDING = 'published/pending.json';
export const INVALIDATION = 'published/invalidation.json';

const Hex = z.string().regex(/^[0-9a-f]{64}$/);
const RecordSchema = z
  .object({
    version: z.literal(1),
    /** Publication counter of the approved snapshot this record refers to. */
    sequence: z.number().int().min(1),
    snapshotSha256: Hex,
    manifestSha256: Hex,
    authorizationHash: Hex,
    methodologyVersion: z.string().min(1),
    at: z.iso.datetime(),
    /** Remote commit that carries the verified content (null while only pending). */
    commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .nullable(),
    state: z.enum(['disclosed', 'invalidated']),
  })
  .strict();
const EntrySchema = z.object({ record: RecordSchema, dataset: PublicDatasetSchema }).strict();
export type DisclosureRecord = z.infer<typeof RecordSchema>;
export type DisclosureEntry = z.infer<typeof EntrySchema>;

const InvalidationSchema = z
  .object({
    version: z.literal(1),
    at: z.iso.datetime(),
    reason: z.enum(['authorization-revoked', 'manual']),
  })
  .strict();
export type Invalidation = z.infer<typeof InvalidationSchema>;

export class DisclosureError extends Error {
  constructor(readonly code: 'disclosure-invalid' | 'no-pending') {
    super(`disclosure error [${code}]`);
    this.name = 'DisclosureError';
  }
}

async function readEntry(fs: StateFs, path: string): Promise<DisclosureEntry | null> {
  const raw = await fs.read(path);
  if (raw === null) return null;
  try {
    return EntrySchema.parse(JSON.parse(raw));
  } catch {
    // An unreadable record must not be mistaken for "nothing was ever disclosed".
    throw new DisclosureError('disclosure-invalid');
  }
}

export const readDisclosure = (fs: StateFs): Promise<DisclosureEntry | null> =>
  readEntry(fs, DISCLOSED);
export const readPending = (fs: StateFs): Promise<DisclosureEntry | null> => readEntry(fs, PENDING);

export async function readInvalidation(fs: StateFs): Promise<Invalidation | null> {
  const raw = await fs.read(INVALIDATION);
  if (raw === null) return null;
  try {
    return InvalidationSchema.parse(JSON.parse(raw));
  } catch {
    throw new DisclosureError('disclosure-invalid');
  }
}

/** Most recent of what is certainly public and what may already be (pending push). */
export async function effectivePrevious(
  fs: StateFs,
): Promise<{ dataset: PublicDataset; record: DisclosureRecord } | null> {
  const [d, p] = await Promise.all([readDisclosure(fs), readPending(fs)]);
  const best = [d, p]
    .filter((e): e is DisclosureEntry => e !== null)
    .sort((a, b) => Date.parse(b.dataset.generatedAt) - Date.parse(a.dataset.generatedAt))[0];
  return best ? { dataset: best.dataset, record: best.record } : null;
}

/** Write-ahead intent: durable BEFORE the public push. */
export async function beginPublication(
  fs: StateFs,
  entry: { record: Omit<DisclosureRecord, 'commit' | 'state'>; dataset: PublicDataset },
): Promise<void> {
  const full = {
    record: { ...entry.record, commit: null, state: 'disclosed' as const },
    dataset: entry.dataset,
  };
  await commitFiles(fs, [[PENDING, canonical(EntrySchema.parse(full))]]);
}

/** Pending -> disclosed, in one private commit, only after the remote content was verified. */
export async function confirmDisclosure(
  fs: StateFs,
  commit: string,
  at: string,
): Promise<DisclosureEntry> {
  const pending = await readPending(fs);
  if (!pending) throw new DisclosureError('no-pending');
  const entry = EntrySchema.parse({
    record: { ...pending.record, commit, at, state: 'disclosed' },
    dataset: pending.dataset,
  });
  // A normal publication also ends any invalidation: it is the new, freshly gated truth.
  await commitFiles(fs, [
    [DISCLOSED, canonical(entry)],
    [PENDING, null],
    [INVALIDATION, null],
  ]);
  return entry;
}

export async function abandonPending(fs: StateFs): Promise<void> {
  if ((await fs.read(PENDING)) !== null) await commitFiles(fs, [[PENDING, null]]);
}

/** The withdrawal was published and verified: the disclosure is kept as history but marked invalidated. */
export async function confirmInvalidated(fs: StateFs, commit: string, at: string): Promise<void> {
  const cur = await readDisclosure(fs);
  const next = cur
    ? EntrySchema.parse({
        record: { ...cur.record, commit, at, state: 'invalidated' },
        dataset: cur.dataset,
      })
    : null;
  await commitFiles(fs, [
    ...(next ? ([[DISCLOSED, canonical(next)]] as Array<[string, string]>) : []),
    [PENDING, null],
  ]);
}

export async function requestInvalidation(
  fs: StateFs,
  reason: Invalidation['reason'],
  at: string,
): Promise<void> {
  if ((await fs.read(INVALIDATION)) !== null) return;
  await commitFiles(fs, [[INVALIDATION, canonical({ version: 1, at, reason })]]);
}
