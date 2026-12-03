import type { StateFs } from '../filesystem/fs.js';
import { migrateManifest } from './migrate.js';
import { safeJson } from '../persistence/partitions.js';
import { commitFiles, sha256, type TxnFiles } from '../transactions/txn.js';
import { ManifestSchema, StateError } from '../persistence/types.js';

const ROOTS = ['events', 'checkpoints', 'coverage', 'published'] as const;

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
  return files.sort();
}

export async function createBackup(fs: StateFs, label: string): Promise<number> {
  if (!/^[a-z0-9-]+$/i.test(label)) throw new StateError('INVALID_INPUT', 'backup label');
  const files = await stateFiles(fs);
  for (const f of files) {
    const data = await fs.read(f);
    if (data !== null) await fs.writeAtomic(`backups/${label}/${f}`, data);
  }
  return files.length;
}

function publishedTimestamp(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as { generatedAt?: unknown; lastPublishedAt?: unknown };
    if (typeof o.lastPublishedAt === 'string') return o.lastPublishedAt;
    if (typeof o.generatedAt === 'string') return o.generatedAt;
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
  const raw = await fs.read(`backups/${label}/manifest.json`);
  if (raw === null) throw new StateError('INVALID_INPUT', 'backup not found');
  const manifest = ManifestSchema.safeParse(migrateManifest(safeJson(raw)).manifest);
  if (!manifest.success) throw new StateError('MANIFEST_INVALID');
  const txn: TxnFiles = [];
  for (const [ym, meta] of Object.entries(manifest.data.partitions)) {
    const path = `events/${ym.slice(0, 4)}/${ym.slice(5, 7)}.json`;
    const data = await fs.read(`backups/${label}/${path}`);
    if (data === null || sha256(data) !== meta.sha256)
      throw new StateError('INTEGRITY', 'backup partition mismatch');
  }
  const curPubTs =
    publishedTimestamp(await fs.read('published/init.json')) ??
    publishedTimestamp(await fs.read('published/approved.json'));
  const bakPubTs =
    publishedTimestamp(await fs.read(`backups/${label}/published/init.json`)) ??
    publishedTimestamp(await fs.read(`backups/${label}/published/approved.json`));
  const preservePublished = curPubTs !== null && (bakPubTs === null || curPubTs > bakPubTs);
  const keep = new Set<string>();
  for (const f of await walkBackup(fs, label)) {
    if (preservePublished && f.startsWith('published/')) continue;
    const data = await fs.read(`backups/${label}/${f}`);
    if (data !== null && f !== 'manifest.json') {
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
