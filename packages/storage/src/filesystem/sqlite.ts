import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { StateError } from '../persistence/types.js';
import type { NodeFsHooks, Precommit, StateFs } from './fs.js';

const padGen = (gen: number): string => `lock/${String(gen).padStart(12, '0')}.json`;

function normalizeRel(rel: string): string {
  if (rel === '' || rel === '.') return '';
  if (rel.startsWith('/') || rel.includes('\0')) throw new Error('path escapes state root');
  const norm = posix.normalize(rel);
  if (norm === '..' || norm.startsWith('../')) throw new Error('path escapes state root');
  return norm === '.' ? '' : norm;
}

function escapeLike(prefix: string): string {
  return prefix.replace(/[\\%_]/g, (c) => `\\${c}`) + '%';
}

function restrictPermissions(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const p = `${dbPath}${suffix}`;
    if (existsSync(p)) {
      try {
        chmodSync(p, 0o600);
      } catch {
        // Best-effort on filesystems without POSIX modes.
      }
    }
  }
}

function verifyFencingInTxn(db: DatabaseSync, fencing: NonNullable<Precommit['fencing']>): void {
  const epoch = fencing.epoch();
  const getStmt = db.prepare('SELECT data FROM kv WHERE path = ?');
  const cur = getStmt.get(padGen(epoch)) as { data: string } | undefined;
  if (!cur) throw new StateError('LOCK_LOST');
  let parsed: { token?: unknown; released?: unknown };
  try {
    parsed = JSON.parse(cur.data) as { token?: unknown; released?: unknown };
  } catch {
    throw new StateError('LOCK_LOST');
  }
  if (parsed.token !== fencing.token || parsed.released === true) {
    throw new StateError('LOCK_LOST');
  }
  const next = getStmt.get(padGen(epoch + 1));
  if (next !== undefined) throw new StateError('LOCK_LOST');
}

/**
 * Transactional local SQLite adapter (`node:sqlite`, WAL mode) with true cross-key atomic fencing.
 * Every fenced mutation checks the active lease generation and absence of generation `epoch + 1`
 * inside the exact same `BEGIN IMMEDIATE ... COMMIT` transaction as the data write.
 */
export function createSqliteFs(dbPath: string, hooks: NodeFsHooks = {}): StateFs {
  mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;');
  db.exec('CREATE TABLE IF NOT EXISTS kv (path TEXT PRIMARY KEY, data TEXT NOT NULL);');
  restrictPermissions(dbPath);

  const stmtGet = db.prepare('SELECT data FROM kv WHERE path = ?');
  const stmtPut = db.prepare('INSERT OR REPLACE INTO kv (path, data) VALUES (?, ?)');
  const stmtInsertExclusive = db.prepare('INSERT OR IGNORE INTO kv (path, data) VALUES (?, ?)');
  const stmtDeleteExact = db.prepare('DELETE FROM kv WHERE path = ?');
  const stmtDeleteTree = db.prepare("DELETE FROM kv WHERE path = ? OR path LIKE ? ESCAPE '\\'");
  const stmtListAll = db.prepare('SELECT path FROM kv');
  const stmtListPrefix = db.prepare("SELECT path FROM kv WHERE path LIKE ? ESCAPE '\\'");

  let closed = false;

  async function runTxn<T>(
    op: 'writeAtomic' | 'createExclusive' | 'rename' | 'remove',
    path: string,
    precommit: Precommit | undefined,
    fn: () => T,
  ): Promise<T> {
    if (closed) throw new Error('SQLite StateFs is closed');
    if (op === 'writeAtomic' || op === 'createExclusive') {
      await hooks.afterPrepare?.(op, path);
    }
    await precommit?.();
    await hooks.afterPrecommit?.(op, path);
    db.exec('BEGIN IMMEDIATE');
    try {
      if (precommit?.fencing) verifyFencingInTxn(db, precommit.fencing);
      const result = fn();
      db.exec('COMMIT');
      restrictPermissions(dbPath);
      return result;
    } catch (e) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if transaction was already aborted.
      }
      throw e;
    }
  }

  return {
    atomicCrossKeyFencing: true,
    async read(path) {
      const key = normalizeRel(path);
      const row = stmtGet.get(key) as { data: string } | undefined;
      return row ? row.data : null;
    },
    async writeAtomic(path, data, precommit) {
      const key = normalizeRel(path);
      await runTxn('writeAtomic', path, precommit, () => {
        stmtPut.run(key, data);
      });
    },
    async createExclusive(path, data, precommit) {
      const key = normalizeRel(path);
      return runTxn('createExclusive', path, precommit, () => {
        const res = stmtInsertExclusive.run(key, data);
        return Number(res.changes) === 1;
      });
    },
    async rename(from, to, precommit) {
      const src = normalizeRel(from);
      const dst = normalizeRel(to);
      await runTxn('rename', to, precommit, () => {
        const row = stmtGet.get(src) as { data: string } | undefined;
        if (!row) throw new Error(`ENOENT: ${src}`);
        stmtPut.run(dst, row.data);
        stmtDeleteExact.run(src);
      });
    },
    async remove(path, precommit) {
      const key = normalizeRel(path);
      await runTxn('remove', path, precommit, () => {
        if (key === '') {
          db.exec('DELETE FROM kv');
          return;
        }
        stmtDeleteTree.run(key, escapeLike(`${key}/`));
      });
    },
    async list(dir) {
      const norm = normalizeRel(dir);
      const prefix = norm === '' ? '' : `${norm}/`;
      const rows = (
        prefix === '' ? stmtListAll.all() : stmtListPrefix.all(escapeLike(prefix))
      ) as Array<{ path: string }>;
      return [...new Set(rows.map((r) => r.path.slice(prefix.length).split('/')[0]!))];
    },
    async close() {
      if (closed) return;
      closed = true;
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      } catch {
        // Ignore checkpoint error on close.
      }
      db.close();
      restrictPermissions(dbPath);
    },
  };
}
