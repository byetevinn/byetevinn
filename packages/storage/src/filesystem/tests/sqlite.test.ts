import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSqliteFs } from '../sqlite.js';
import { openStore } from '../../persistence/store.js';
import {
  acquireLock,
  assertAtomicCrossKeyFencing,
  checkStateSerializationPolicy,
  fenceFs,
  hasAtomicCrossKeyFencing,
  LEASE_TTL_MS,
} from '../../transactions/lock.js';
import { commitFiles, recover } from '../../transactions/txn.js';

let dir: string | undefined;

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe('createSqliteFs (F49 transactional local SQLite)', () => {
  it('exposes atomicCrossKeyFencing: true and passes serialization policy without env flag', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-sqlite-'));
    const dbPath = join(dir, 'protected', 'state.sqlite');
    const fs = createSqliteFs(dbPath);
    try {
      expect(hasAtomicCrossKeyFencing(fs)).toBe(true);
      expect(() => assertAtomicCrossKeyFencing(fs)).not.toThrow();
      expect(checkStateSerializationPolicy(fs, {}, { persisting: true })).toEqual({
        allowed: true,
      });
      const dirMode = (await stat(join(dir, 'protected'))).mode & 0o777;
      const dbMode = (await stat(dbPath)).mode & 0o777;
      expect(dirMode).toBe(0o700);
      expect(dbMode).toBe(0o600);
    } finally {
      await fs.close?.();
    }
  });

  it('implements StateFs contract, path confinement, and exclusive create contention', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-sqlite-'));
    const fs = createSqliteFs(join(dir, 'state.sqlite'));
    try {
      await fs.writeAtomic('events/2026/01.json', '{"a":1}');
      await fs.writeAtomic('events/2026/02.json', '{"b":2}');
      expect(await fs.read('events/2026/01.json')).toBe('{"a":1}');
      expect((await fs.list('events/2026')).sort()).toEqual(['01.json', '02.json']);
      expect(await fs.list('events')).toEqual(['2026']);

      const wins = await Promise.all([
        fs.createExclusive('lock/000000000001.json', 'w1'),
        fs.createExclusive('lock/000000000001.json', 'w2'),
        fs.createExclusive('lock/000000000001.json', 'w3'),
      ]);
      expect(wins.filter(Boolean)).toHaveLength(1);

      await fs.rename('events/2026/02.json', 'events/2026/03.json');
      expect(await fs.read('events/2026/02.json')).toBeNull();
      expect(await fs.read('events/2026/03.json')).toBe('{"b":2}');

      await fs.remove('events/2026');
      expect(await fs.list('events/2026')).toEqual([]);
      await expect(fs.read('../escape.json')).rejects.toThrow(/escapes/);
    } finally {
      await fs.close?.();
    }
  });

  it('supports crash recovery (roll-forward & roll-back) and Store commits', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-sqlite-'));
    const dbPath = join(dir, 'state.sqlite');
    const fs = createSqliteFs(dbPath);
    try {
      // Uncommitted staging -> roll-back
      await fs.writeAtomic('staging/tx1/a.json', 'stale');
      expect(await recover(fs)).toBe('rolled-back');
      expect(await fs.read('a.json')).toBeNull();

      // Committed journal -> roll-forward
      await fs.writeAtomic('staging/tx2/a.json', 'good');
      const { sha256 } = await import('../../transactions/txn.js');
      await fs.writeAtomic(
        'journal/pending.json',
        JSON.stringify({ txid: 'tx2', entries: [{ path: 'a.json', sha256: sha256('good') }] }),
      );
      expect(await recover(fs)).toBe('rolled-forward');
      expect(await fs.read('a.json')).toBe('good');

      await commitFiles(fs, [['b.json', '2']]);
      expect(await fs.read('b.json')).toBe('2');

      const store = await openStore(fs, {
        owner: 'test',
        methodologyVersion: 'm1',
        now: () => 1_000_000,
      });
      await store.commit({
        events: [
          {
            id: 'e1',
            occurredAt: '2026-12-04T12:00:00Z',
            updatedAt: '2026-12-04T12:00:00Z',
          },
        ],
      });
      await store.close();
    } finally {
      await fs.close?.();
    }

    // Reopen persisted SQLite DB and verify durability
    const fs2 = createSqliteFs(dbPath);
    try {
      const store2 = await openStore(fs2, {
        owner: 'test2',
        methodologyVersion: 'm1',
        now: () => 1_000_100,
      });
      const loaded = await store2.loadEvents();
      expect(loaded).toHaveLength(1);
      expect(loaded[0]?.id).toBe('e1');
      await store2.close();
    } finally {
      await fs2.close?.();
    }
  });

  it('rejects stale writer inside BEGIN IMMEDIATE when another writer advances epoch', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-sqlite-'));
    const dbPath = join(dir, 'state.sqlite');
    let t = 1_000_000;
    const fsA = createSqliteFs(dbPath);
    const fsB = createSqliteFs(dbPath);
    try {
      const lockA = await acquireLock(fsA, 'A', () => t);
      const fencedA = fenceFs(fsA, lockA);
      await fencedA.writeAtomic('state/x.json', 'from-A-1');

      t += LEASE_TTL_MS + 1_000;
      const lockB = await acquireLock(fsB, 'B', () => t);
      const fencedB = fenceFs(fsB, lockB);
      await fencedB.writeAtomic('state/x.json', 'from-B');

      await expect(fencedA.writeAtomic('state/x.json', 'from-A-stale')).rejects.toThrow(
        /LOCK_LOST/,
      );
      expect(await fsB.read('state/x.json')).toBe('from-B');
    } finally {
      await fsA.close?.();
      await fsB.close?.();
    }
  });
});
