import { createHash, randomBytes } from 'node:crypto';
import type { StateFs } from '../filesystem/fs.js';
import { StateError } from '../persistence/types.js';
import { z } from 'zod';

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

const JOURNAL = 'journal/pending.json';
const JournalSchema = z
  .object({
    txid: z.string(),
    entries: z.array(z.object({ path: z.string(), sha256: z.string().nullable() }).strict()),
  })
  .strict();

/** Ordered writes (`null` deletes). The manifest is passed last so it is the final visible change. */
export type TxnFiles = Array<[path: string, data: string | null]>;

async function applyEntries(
  fs: StateFs,
  txid: string,
  entries: z.infer<typeof JournalSchema>['entries'],
) {
  for (const e of entries) {
    if (e.sha256 === null) {
      await fs.remove(e.path);
      continue;
    }
    const staged = `staging/${txid}/${e.path}`;
    if ((await fs.read(staged)) !== null) await fs.rename(staged, e.path);
    else {
      // Already moved by an interrupted earlier apply: it must match the journal, else state is corrupt.
      const now = await fs.read(e.path);
      if (now === null || sha256(now) !== e.sha256)
        throw new StateError('STATE_CORRUPT', 'journal entry lost');
    }
  }
}

/**
 * Multi-file commit protocol (renames are atomic per file only, never globally):
 * 1. stage every file under `staging/<txid>/`; 2. atomically write the journal marker (the commit
 * point); 3. roll the entries into place; 4. drop the marker and the staging area.
 * Before step 2 a crash rolls back (staging discarded); after it, recovery rolls forward.
 */
export async function commitFiles(fs: StateFs, files: TxnFiles): Promise<void> {
  const txid = `${Date.now()}-${randomBytes(4).toString('hex')}`;
  const entries: z.infer<typeof JournalSchema>['entries'] = [];
  for (const [path, data] of files) {
    if (data === null) entries.push({ path, sha256: null });
    else {
      await fs.writeAtomic(`staging/${txid}/${path}`, data);
      entries.push({ path, sha256: sha256(data) });
    }
  }
  await fs.writeAtomic(JOURNAL, JSON.stringify({ txid, entries }));
  await applyEntries(fs, txid, entries);
  await fs.remove(JOURNAL);
  await fs.remove(`staging/${txid}`);
}

/** Completes a committed transaction or discards an uncommitted one. Idempotent. */
export async function recover(fs: StateFs): Promise<'clean' | 'rolled-forward' | 'rolled-back'> {
  const raw = await fs.read(JOURNAL);
  if (raw !== null) {
    let journal: z.infer<typeof JournalSchema>;
    try {
      journal = JournalSchema.parse(JSON.parse(raw));
    } catch {
      throw new StateError('STATE_CORRUPT', 'journal unreadable');
    }
    await applyEntries(fs, journal.txid, journal.entries);
    await fs.remove(JOURNAL);
    await fs.remove(`staging/${journal.txid}`);
    return 'rolled-forward';
  }
  const leftovers = await fs.list('staging');
  for (const name of leftovers) await fs.remove(`staging/${name}`);
  return leftovers.length > 0 ? 'rolled-back' : 'clean';
}
