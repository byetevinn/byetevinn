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
  'indexes/code-enrichment.json',
] as const;
const DERIVED_CACHE_FILES = new Set(['indexes/day-state.json', 'indexes/languages.json']);

async function walk(fs: StateFs, dir: string): Promise<string[]> {
  const out: string[] = [];
  for (const name of await fs.list(dir)) {
    const path = dir === '' ? name : `${dir}/${name}`;
    if (name.endsWith('.json')) out.push(path);
    else out.push(...(await walk(fs, path)));
  }
  return out;
}

/** Every durable state file (not locks, journals, staging, derived caches, or backups). */
export async function stateFiles(fs: StateFs): Promise<string[]> {
  const files = ['manifest.json'];
  for (const root of ROOTS) files.push(...(await walk(fs, root)));
  files.push(...(await walk(fs, 'indexes/recovery')));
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

const DISCLOSURE_HISTORY = 'published/disclosure-history.json';

function parseHistoryEntry(raw: string | null): {
  valid: boolean;
  complete: boolean;
  periods: Array<{ key: string; start: string; end: string; metrics: string[] }>;
  records: string[];
} | null {
  if (raw === null) return null;
  try {
    const p = JSON.parse(raw) as {
      version?: unknown;
      complete?: unknown;
      periods?: unknown;
      records?: unknown;
    };
    if (
      p.version !== 1 ||
      typeof p.complete !== 'boolean' ||
      !Array.isArray(p.periods) ||
      !Array.isArray(p.records)
    ) {
      return { valid: false, complete: false, periods: [], records: [] };
    }
    return {
      valid: true,
      complete: p.complete,
      periods: p.periods as Array<{ key: string; start: string; end: string; metrics: string[] }>,
      records: p.records as string[],
    };
  } catch {
    return { valid: false, complete: false, periods: [], records: [] };
  }
}

function mergeDisclosureHistoryJson(
  curRaw: string | null,
  bakRaw: string | null,
  curHasLegacy: boolean,
  bakHasLegacy: boolean,
): string | null {
  if (curRaw === null && bakRaw === null) return null;
  const cur = parseHistoryEntry(curRaw);
  const bak = parseHistoryEntry(bakRaw);
  const map = new Map<string, { start: string; end: string; metrics: Set<string> }>();
  for (const src of [cur?.periods ?? [], bak?.periods ?? []]) {
    for (const p of src) {
      if (!p || typeof p.key !== 'string' || !Array.isArray(p.metrics)) continue;
      const ex = map.get(p.key);
      if (!ex) map.set(p.key, { start: p.start, end: p.end, metrics: new Set(p.metrics) });
      else {
        if (p.start < ex.start) ex.start = p.start;
        if (p.end > ex.end) ex.end = p.end;
        for (const m of p.metrics) ex.metrics.add(m);
      }
    }
  }
  const recs = new Set([...(cur?.records ?? []), ...(bak?.records ?? [])]);
  const curOk = cur ? cur.valid && cur.complete : !curHasLegacy;
  const bakOk = bak ? bak.valid && bak.complete : !bakHasLegacy;
  return JSON.stringify({
    version: 1,
    complete: curOk && bakOk,
    periods: [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => ({
        key,
        start: v.start,
        end: v.end,
        metrics: [...v.metrics].sort(),
      })),
    records: [...recs].sort(),
  });
}

/**
 * Restores a verified backup in one commit; files absent from the backup are removed,
 * except existing `published/*` state when the backup lacks it or is older than what was
 * already publicly disclosed, and `published/disclosure-history.json` which is merged monotonically.
 */
export async function restoreBackup(
  fs: StateFs,
  label: string,
  opts?: { allowLegacyWithoutCodeEnrichment?: boolean },
): Promise<void> {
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
  const curHasCodeQueue = (await fs.read('indexes/code-enrichment.json')) !== null;
  const bakFiles = await walkBackup(fs, label);
  if (
    curHasCodeQueue &&
    !bakFiles.includes('indexes/code-enrichment.json') &&
    !opts?.allowLegacyWithoutCodeEnrichment
  ) {
    throw new StateError('INTEGRITY', 'backup missing durable code-enrichment queue');
  }
  // Current published state is kept unless the backup is provably at least as new (by sequence);
  // an old restore never erases knowledge of a more recent disclosure.
  const curSeq = publishedSequence(await fs.read('published/init.json'));
  const bakSeq = publishedSequence(await fs.read(`backups/${label}/published/init.json`));
  const curHasPublished =
    curSeq !== null ||
    (
      await Promise.all([
        fs.read('published/approved.json'),
        fs.read('published/disclosed.json'),
        fs.read('published/pending.json'),
        fs.read(DISCLOSURE_HISTORY),
        fs.read('published/invalidation.json'),
      ])
    ).some((x) => x !== null);
  const preservePublished =
    curHasPublished && (bakSeq === null || curSeq === null || curSeq >= bakSeq);
  const keep = new Set<string>();
  const curHistRaw = await fs.read(DISCLOSURE_HISTORY);
  let bakHistRaw: string | null = null;
  for (const f of bakFiles) {
    if (DERIVED_CACHE_FILES.has(f)) continue;
    if (f === DISCLOSURE_HISTORY) {
      bakHistRaw = await fs.read(`backups/${label}/${f}`);
      continue;
    }
    if (preservePublished && f.startsWith('published/')) continue;
    const data = await fs.read(`backups/${label}/${f}`);
    if (data !== null && f !== 'manifest.json' && f !== META) {
      keep.add(f);
      txn.push([f, data]);
    }
  }
  const [curLegacy, bakLegacy] = await Promise.all([
    Promise.all([fs.read('published/disclosed.json'), fs.read('published/pending.json')]).then(
      (xs) => xs.some((x) => x !== null),
    ),
    Promise.all([
      fs.read(`backups/${label}/published/disclosed.json`),
      fs.read(`backups/${label}/published/pending.json`),
    ]).then((xs) => xs.some((x) => x !== null)),
  ]);
  const mergedHist = mergeDisclosureHistoryJson(curHistRaw, bakHistRaw, curLegacy, bakLegacy);
  if (mergedHist !== null) {
    keep.add(DISCLOSURE_HISTORY);
    txn.push([DISCLOSURE_HISTORY, mergedHist]);
  }
  for (const cacheFile of DERIVED_CACHE_FILES) {
    if ((await fs.read(cacheFile)) !== null) txn.push([cacheFile, null]);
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
