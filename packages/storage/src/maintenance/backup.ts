import { z } from 'zod';
import type { StateFs } from '../filesystem/fs.js';
import { isFenced } from '../transactions/lock.js';
import { migrateManifest } from './migrate.js';
import { safeJson } from '../persistence/partitions.js';
import { commitFiles, sha256, type TxnFiles } from '../transactions/txn.js';
import { ManifestSchema, StateError } from '../persistence/types.js';

const ROOTS = ['events', 'checkpoints', 'coverage', 'published'] as const;
const DURABLE_INDEX_FILES = [
  'indexes/consolidation-conflicts.json',
  'indexes/source-quarantine.json',
] as const;

async function walk(fs: StateFs, dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of await fs.list(dir)) {
    const path = dir === '' ? name : `${dir}/${name}`;
    if (name.endsWith('.json')) out.push(path);
    else out.push(...(await walk(fs, path)));
  }
  return out;
}

/** Every durable state file (not locks, journals, staging or backups). */
export async function stateFiles(fs: StateFs): Promise<string[]> {
  const files = ['manifest.json'];
  for (const root of ROOTS) files.push(...(await walk(fs, root)));
  for (const idx of DURABLE_INDEX_FILES) {
    if ((await fs.read(idx)) !== null) files.push(idx);
  }
  return files.sort();
}

const META = 'backup-meta.json';

/** Backup/restore/retention only run under the single-writer lease (`withStateLock` or a store's `fs`). */
export function assertFenced(fs: StateFs): void {
  if (!isFenced(fs)) throw new StateError('LOCKED', 'maintenance requires the state lease');
}

/**
 * Backups are complete only when `backup-meta.json` exists: it is written LAST and lists every file
 * with its hash, so an interrupted or partial backup can never be restored as if it were valid.
 */
export async function createBackup(fs: StateFs, label: string): Promise<number> {
  assertFenced(fs);
  if (!/^[a-z0-9-]+$/i.test(label)) throw new StateError('INVALID_INPUT', 'backup label');
  const files = await stateFiles(fs);
  const hashes: Record<string, string> = {};
  for (const f of files) {
    const data = await fs.read(f);
    if (data === null) continue;
    await fs.writeAtomic(`backups/${label}/${f}`, data);
    hashes[f] = sha256(data);
  }
  await fs.writeAtomic(`backups/${label}/${META}`, JSON.stringify({ version: 1, files: hashes }));
  return Object.keys(hashes).length;
}

async function verifyBackupComplete(fs: StateFs, label: string): Promise<void> {
  const raw = await fs.read(`backups/${label}/${META}`);
  if (raw === null) throw new StateError('INTEGRITY', 'backup incomplete');
  const meta = z
    .object({ version: z.literal(1), files: z.record(z.string(), z.string()) })
    .safeParse(safeJson(raw));
  if (!meta.success) throw new StateError('INTEGRITY', 'backup incomplete');
  for (const [path, hash] of Object.entries(meta.data.files)) {
    const data = await fs.read(`backups/${label}/${path}`);
    if (data === null || sha256(data) !== hash)
      throw new StateError('INTEGRITY', 'backup incomplete');
  }
  for (const path of await walkBackup(fs, label)) {
    if (path !== META && !(path in meta.data.files))
      throw new StateError('INTEGRITY', 'backup has unlisted files');
  }
}

/**
 * Monotonic publication sequence from `published/init.json` (legacy markers count as 1). Ordering
 * never relies on timestamps; unreadable or absent metadata yields `null`.
 */
function publishedSequence(raw: string | null): number | null {
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as { lastPublishedAt?: unknown; sequence?: unknown };
    if (typeof o.sequence === 'number' && Number.isInteger(o.sequence) && o.sequence >= 1)
      return o.sequence;
    if (typeof o.lastPublishedAt === 'string') return 1;
  } catch {
    /* ignore unreadable metadata */
  }
  return null;
}

/**
 * Restores a verified backup in one commit; files absent from the backup are removed,
 * except existing `published/*` state when the backup lacks it or is older than what was
 * already publicly disclosed.
 */
export async function restoreBackup(fs: StateFs, label: string): Promise<void> {
  assertFenced(fs);
  const raw = await fs.read(`backups/${label}/manifest.json`);
  if (raw === null) throw new StateError('INVALID_INPUT', 'backup not found');
  await verifyBackupComplete(fs, label);
  const manifest = ManifestSchema.safeParse(migrateManifest(safeJson(raw)).manifest);
  if (!manifest.success) throw new StateError('MANIFEST_INVALID');
  const txn: TxnFiles = [];
  for (const [ym, meta] of Object.entries(manifest.data.partitions)) {
    const path = `events/${ym.slice(0, 4)}/${ym.slice(5, 7)}.json`;
    const data = await fs.read(`backups/${label}/${path}`);
    if (data === null || sha256(data) !== meta.sha256)
      throw new StateError('INTEGRITY', 'backup partition mismatch');
  }
  // Current published state is kept unless the backup is provably at least as new (by sequence);
  // an old restore never erases knowledge of a more recent disclosure.
  const curSeq = publishedSequence(await fs.read('published/init.json'));
  const bakSeq = publishedSequence(await fs.read(`backups/${label}/published/init.json`));
  const curHasPublished = (await fs.read('published/approved.json')) !== null || curSeq !== null;
  const preservePublished =
    curHasPublished && (bakSeq === null || curSeq === null || curSeq >= bakSeq);
  const keep = new Set<string>();
  for (const f of await walkBackup(fs, label)) {
    if (preservePublished && f.startsWith('published/')) continue;
    const data = await fs.read(`backups/${label}/${f}`);
    if (data !== null && f !== 'manifest.json' && f !== META) {
      keep.add(f);
      txn.push([f, data]);
    }
  }
  for (const f of await stateFiles(fs)) {
    if (f === 'manifest.json' || keep.has(f)) continue;
    if (preservePublished && f.startsWith('published/')) continue;
    txn.push([f, null]);
  }
  txn.push(['manifest.json', raw]);
  await commitFiles(fs, txn);
}

async function walkBackup(fs: StateFs, label: string): Promise<string[]> {
  const out: string[] = [];
  const rec = async (dir: string): Promise<void> => {
    for (const name of await fs.list(`backups/${label}/${dir}`.replace(/\/$/, ''))) {
      const rel = dir === '' ? name : `${dir}/${name}`;
      if (name.endsWith('.json')) out.push(rel);
      else await rec(rel);
    }
  };
  await rec('');
  return out;
}
