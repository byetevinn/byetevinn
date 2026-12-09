import {
  periodKey,
  PublicDatasetSchema,
  recordKey,
  type PublicDataset,
} from '@byetevinn/contracts';
import { type DisclosedHistory } from '@byetevinn/privacy';
import { canonical, commitFiles, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';
import { buildNextDisclosureHistoryFile, loadDisclosedHistory } from './disclosure-history.js';
import { WITHDRAWAL_CONFIRMED, withdrawalConfirmationFile } from './withdrawal-confirmation.js';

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
/** Intents replaced before being confirmed: their push may still have happened, so they stay "potentially public". */
export const MAYBE_DIR = 'published/maybe';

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
  constructor(readonly code: 'disclosure-invalid' | 'no-pending' | 'intent-mismatch') {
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

async function readMaybe(fs: StateFs): Promise<DisclosureEntry[]> {
  const out: DisclosureEntry[] = [];
  for (const name of (await fs.list(MAYBE_DIR)).sort()) {
    const e = await readEntry(fs, `${MAYBE_DIR}/${name}`);
    if (e) out.push(e);
  }
  return out;
}

function mergeInferenceHistory(
  best: DisclosureEntry,
  others: readonly DisclosureEntry[],
): PublicDataset {
  const compatible = others.filter(
    (o) =>
      o !== best &&
      o.record.authorizationHash === best.record.authorizationHash &&
      o.record.methodologyVersion === best.record.methodologyVersion,
  );
  if (compatible.length === 0) return best.dataset;
  const periods = new Map(
    best.dataset.periods.map((p) => [periodKey(p.period), structuredClone(p)]),
  );
  const records = new Map(best.dataset.records.map((r) => [recordKey(r), structuredClone(r)]));
  for (const o of compatible) {
    for (const p of o.dataset.periods) {
      const k = periodKey(p.period);
      const cur = periods.get(k);
      if (!cur) periods.set(k, structuredClone(p));
      else {
        for (const [mId, val] of Object.entries(p.metrics)) {
          if (
            val?.status === 'suppressed' &&
            cur.metrics[mId as keyof typeof cur.metrics]?.status !== 'suppressed'
          ) {
            (cur.metrics as Record<string, unknown>)[mId] = val;
          }
        }
      }
    }
    for (const r of o.dataset.records) {
      const k = recordKey(r);
      const cur = records.get(k);
      if (!cur || (r.status === 'suppressed' && cur.status !== 'suppressed')) {
        records.set(k, structuredClone(r));
      }
    }
  }
  return { ...best.dataset, periods: [...periods.values()], records: [...records.values()] };
}

/**
 * The reference for the privacy gate: the most recent snapshot that is certainly public OR may be
 * (pending intent, or an intent replaced before confirmation), enriched with any periods/records
 * (especially suppressed ones) from other possibly-disclosed entries of the same auth & methodology.
 */
export async function effectivePrevious(fs: StateFs): Promise<{
  dataset: PublicDataset;
  record: DisclosureRecord;
  disclosedHistory: DisclosedHistory;
} | null> {
  const [d, p, maybe] = await Promise.all([readDisclosure(fs), readPending(fs), readMaybe(fs)]);
  const ranked = [
    ...(p ? [{ e: p, rank: 3 }] : []),
    ...maybe.map((e) => ({ e, rank: 2 })),
    ...(d ? [{ e: d, rank: 1 }] : []),
  ].sort(
    (a, b) =>
      Date.parse(b.e.dataset.generatedAt) - Date.parse(a.e.dataset.generatedAt) ||
      b.e.record.sequence - a.e.record.sequence ||
      b.rank - a.rank,
  );
  const best = ranked[0]?.e;
  if (!best) return null;
  const entries = ranked.map((r) => r.e);
  const disclosedHistory = await loadDisclosedHistory(
    fs,
    entries.map((e) => e.dataset),
  );
  return {
    dataset: mergeInferenceHistory(best, entries),
    record: best.record,
    disclosedHistory,
  };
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
  const parsed = EntrySchema.parse(full);
  const [old, curDisclosed, maybe, invalidation, withdrawal] = await Promise.all([
    readPending(fs),
    readDisclosure(fs),
    readMaybe(fs),
    fs.read(INVALIDATION),
    fs.read(WITHDRAWAL_CONFIRMED),
  ]);
  const priorDatasets = [curDisclosed, old, ...maybe].flatMap((e) => (e ? [e.dataset] : []));
  const historyFile = await buildNextDisclosureHistoryFile(
    fs,
    [...priorDatasets, parsed.dataset],
    priorDatasets.length > 0 || invalidation !== null || withdrawal !== null,
  );
  const archive: Array<[string, string]> =
    old && old.record.manifestSha256 !== parsed.record.manifestSha256
      ? [[`${MAYBE_DIR}/${old.record.manifestSha256}.json`, canonical(old)]]
      : [];
  await commitFiles(fs, [...archive, [PENDING, canonical(parsed)], historyFile]);
}

/** Pending -> disclosed, in one private commit, only after the remote content was verified. */
export async function confirmDisclosure(
  fs: StateFs,
  commit: string,
  at: string,
  expectManifestSha256: string,
): Promise<DisclosureEntry> {
  const pending = await readPending(fs);
  if (!pending) throw new DisclosureError('no-pending');
  // Never record a different intent than the content that was verified on the remote.
  if (pending.record.manifestSha256 !== expectManifestSha256)
    throw new DisclosureError('intent-mismatch');
  const entry = EntrySchema.parse({
    record: { ...pending.record, commit, at, state: 'disclosed' },
    dataset: pending.dataset,
  });
  // A normal publication also ends any invalidation: it is the new, freshly gated truth.
  // Archived intents not newer than what is now verified public no longer matter for the gate.
  const maybe = await readMaybe(fs);
  const stale = maybe
    .filter((m) => Date.parse(m.dataset.generatedAt) <= Date.parse(entry.dataset.generatedAt))
    .map((m): [string, null] => [`${MAYBE_DIR}/${m.record.manifestSha256}.json`, null]);
  const historyFile = await buildNextDisclosureHistoryFile(
    fs,
    [...maybe.map((m) => m.dataset), entry.dataset],
    true,
  );
  await commitFiles(fs, [
    [DISCLOSED, canonical(entry)],
    [PENDING, null],
    [INVALIDATION, null],
    [WITHDRAWAL_CONFIRMED, null],
    historyFile,
    ...stale,
  ]);
  return entry;
}

export async function abandonPending(fs: StateFs): Promise<void> {
  if ((await fs.read(PENDING)) !== null) await commitFiles(fs, [[PENDING, null]]);
}

/** The withdrawal was published and verified: the disclosure is kept as history but marked invalidated. */
export async function confirmInvalidated(fs: StateFs, commit: string, at: string): Promise<void> {
  // An unreadable disclosure record is left as is (never rewritten from nothing).
  let incomplete = false;
  const onInvalid = () => {
    incomplete = true;
    return null;
  };
  const [cur, pending, maybe] = await Promise.all([
    readDisclosure(fs).catch(onInvalid),
    readPending(fs).catch(onInvalid),
    readMaybe(fs).catch(onInvalid),
  ]);
  const priorDatasets = [cur, pending, ...(maybe ?? [])].flatMap((e) => (e ? [e.dataset] : []));
  const historyFile = await buildNextDisclosureHistoryFile(
    fs,
    priorDatasets,
    true,
    incomplete || priorDatasets.length === 0,
  );
  const next = cur
    ? EntrySchema.parse({
        record: { ...cur.record, commit, at, state: 'invalidated' },
        dataset: cur.dataset,
      })
    : null;
  const receipt = await withdrawalConfirmationFile(fs, commit, at);
  await commitFiles(fs, [
    ...(next ? ([[DISCLOSED, canonical(next)]] as Array<[string, string]>) : []),
    [PENDING, null],
    historyFile,
    ...(receipt ? [receipt] : []),
  ]);
}

export async function requestInvalidation(
  fs: StateFs,
  reason: Invalidation['reason'],
  at: string,
): Promise<void> {
  if ((await fs.read(INVALIDATION)) !== null) return;
  await commitFiles(fs, [
    [INVALIDATION, canonical({ version: 1, at, reason })],
    [WITHDRAWAL_CONFIRMED, null],
  ]);
}
