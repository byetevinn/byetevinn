import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createNodeFs, type StateFs } from '../filesystem/fs.js';
import { createSqliteFs } from '../filesystem/sqlite.js';
import { StateError } from '../persistence/types.js';
import { withStateLock } from '../transactions/lock.js';
import { recover, sha256 } from '../transactions/txn.js';

const SQLITE_FILE = 'state.sqlite';
const MIGRATION_MARKER = 'migration/node-to-sqlite.json';
const SKIP_TOP_LEVEL = new Set(['backups', 'journal', 'lock', 'staging']);

export interface MigrationReport {
  status: 'migrated' | 'already-migrated';
  keysCopied: number;
  backupPrefix: string | null;
  digest: string;
}

async function collectKeys(fs: StateFs, dir = ''): Promise<string[]> {
  const entries = await fs.list(dir);
  const out: string[] = [];
  for (const name of entries.sort()) {
    if (dir === '' && (SKIP_TOP_LEVEL.has(name) || name.startsWith(SQLITE_FILE))) continue;
    const rel = dir === '' ? name : `${dir}/${name}`;
    try {
      const val = await fs.read(rel);
      if (val !== null) out.push(rel);
      else out.push(...(await collectKeys(fs, rel)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EISDIR') {
        out.push(...(await collectKeys(fs, rel)));
      } else {
        throw e;
      }
    }
  }
  return out;
}

function digestManifest(entries: Array<{ path: string; sha256: string }>): string {
  return sha256(entries.map((e) => `${e.path}:${e.sha256}`).join('\n'));
}

/**
 * Idempotently migrates a legacy JSON `StateFs` directory into transactional `state.sqlite`.
 * Requires lease quiescence, creates a verified pre-migration backup under `backups/`,
 * copies all state keys (including `published/`, `authorization.json`, `checkpoints/`, `events/`),
 * and verifies 100% SHA-256 parity before recording the migration marker.
 */
export async function migrateNodeStateToSqlite(
  stateDir: string,
  opts: { now?: () => number; dbPath?: string } = {},
): Promise<MigrationReport> {
  const now = opts.now ?? Date.now;
  const dbPath = opts.dbPath ?? join(stateDir, SQLITE_FILE);
  const nodeFs = createNodeFs(stateDir);

  if (existsSync(dbPath)) {
    const existing = createSqliteFs(dbPath);
    try {
      const markerRaw = await existing.read(MIGRATION_MARKER);
      if (markerRaw !== null) {
        const marker = JSON.parse(markerRaw) as {
          keysCopied: number;
          backupPrefix: string;
          digest: string;
        };
        return {
          status: 'already-migrated',
          keysCopied: marker.keysCopied,
          backupPrefix: marker.backupPrefix,
          digest: marker.digest,
        };
      }
    } finally {
      await existing.close?.();
    }
  }

  return withStateLock(nodeFs, 'sqlite-migrate', now, async (fencedNode) => {
    await recover(fencedNode);
    const keys = await collectKeys(nodeFs);
    const entries: Array<{ path: string; data: string; sha256: string }> = [];
    for (const k of keys) {
      const data = await nodeFs.read(k);
      if (data === null)
        throw new StateError('STATE_CORRUPT', `missing key during migration: ${k}`);
      entries.push({ path: k, data, sha256: sha256(data) });
    }

    const backupPrefix = `backups/pre-sqlite-${now()}`;
    for (const e of entries) {
      await fencedNode.writeAtomic(`${backupPrefix}/${e.path}`, e.data);
    }
    const digest = digestManifest(entries);
    await fencedNode.writeAtomic(
      `${backupPrefix}/manifest.sha256.json`,
      JSON.stringify({ createdAt: now(), keys: entries.length, digest }),
    );

    const sqliteFs = createSqliteFs(dbPath);
    try {
      for (const e of entries) {
        await sqliteFs.writeAtomic(e.path, e.data);
      }
      for (const e of entries) {
        const actual = await sqliteFs.read(e.path);
        if (actual === null || sha256(actual) !== e.sha256) {
          throw new StateError('STATE_CORRUPT', `parity mismatch on ${e.path}`);
        }
      }
      await sqliteFs.writeAtomic(
        MIGRATION_MARKER,
        JSON.stringify({ migratedAt: now(), keysCopied: entries.length, backupPrefix, digest }),
      );
    } finally {
      await sqliteFs.close?.();
    }

    return { status: 'migrated', keysCopied: entries.length, backupPrefix, digest };
  });
}

/**
 * Opens `createSqliteFs` when `state.sqlite` exists or `BYETEVINN_STATE_BACKEND=sqlite`;
 * otherwise falls back to `createNodeFs` (preserving fail-closed `BYETEVINN_STATE_SERIALIZED` tests).
 */
export function openStateFs(
  stateDir: string,
  env: Readonly<Record<string, string | undefined>> = {},
): StateFs {
  const dbPath = join(stateDir, SQLITE_FILE);
  if (existsSync(dbPath) || env['BYETEVINN_STATE_BACKEND'] === 'sqlite') {
    return createSqliteFs(dbPath);
  }
  return createNodeFs(stateDir);
}
