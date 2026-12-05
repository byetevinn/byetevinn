import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createNodeFs } from '../../filesystem/fs.js';
import { openStore } from '../../persistence/store.js';
import { acquireLock } from '../../transactions/lock.js';
import { migrateNodeStateToSqlite, openStateFs } from '../sqlite-migrate.js';

let dir: string | undefined;

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('migrateNodeStateToSqlite', () => {
  it('migrates legacy NodeFs state idempotently with backup and 100% SHA-256 parity', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-mig-'));
    const nodeFs = createNodeFs(dir);
    const store = await openStore(nodeFs, {
      owner: 'seed',
      methodologyVersion: 'm1',
      now: () => 1_000,
    });
    await store.commit({
      events: [
        {
          id: 'ev1',
          occurredAt: '2026-12-04T10:00:00Z',
          updatedAt: '2026-12-04T10:00:00Z',
        },
      ],
      checkpoints: [
        {
          collector: 'commits',
          sourceId: 'repo:1',
          state: 'complete',
          lastRunAt: '2026-12-04T10:00:00Z',
          lastSuccessAt: '2026-12-04T10:00:00Z',
          cursor: 'c1',
          window: null,
          coveredThrough: '2026-12-04T10:00:00Z',
          gaps: [],
          schemaVersion: 1,
          methodologyVersion: 'm1',
        },
      ],
    });
    await store.close();
    await nodeFs.writeAtomic('published/approved.json', '{"ok":true}');
    await nodeFs.writeAtomic('authorization.json', '{"authorized":true}');

    const r1 = await migrateNodeStateToSqlite(dir, { now: () => 2_000 });
    expect(r1.status).toBe('migrated');
    expect(r1.keysCopied).toBeGreaterThanOrEqual(5);
    expect(r1.backupPrefix).toBe('backups/pre-sqlite-2000');

    // Idempotent second run does not overwrite SQLite state
    const r2 = await migrateNodeStateToSqlite(dir, { now: () => 3_000 });
    expect(r2.status).toBe('already-migrated');
    expect(r2.digest).toBe(r1.digest);

    // openStateFs now auto-selects SQLite with atomicCrossKeyFencing: true
    const opened = openStateFs(dir, {});
    try {
      expect(opened.atomicCrossKeyFencing).toBe(true);
      expect(await opened.read('published/approved.json')).toBe('{"ok":true}');
      expect(await opened.read('authorization.json')).toBe('{"authorized":true}');
      const s2 = await openStore(opened, {
        owner: 'verify',
        methodologyVersion: 'm1',
        now: () => 4_000,
      });
      expect(await s2.loadEvents()).toHaveLength(1);
      expect((await s2.loadCheckpoint('commits', 'repo:1'))?.cursor).toBe('c1');
      await s2.close();
    } finally {
      await opened.close?.();
    }
  });

  it('refuses migration when an active unexpired lease is held', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-mig-'));
    const nodeFs = createNodeFs(dir);
    await acquireLock(nodeFs, 'active-writer', () => 1_000_000);
    await expect(migrateNodeStateToSqlite(dir, { now: () => 1_000_500 })).rejects.toThrow(/LOCKED/);
  });
});
