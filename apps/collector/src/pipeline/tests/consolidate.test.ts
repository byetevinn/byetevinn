import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@byetevinn/collection';
import {
  createBackup,
  createSqliteFs,
  openStore,
  restoreBackup,
  verifyIntegrity,
} from '@byetevinn/storage';
import { consolidateIntoStore } from '../consolidate.js';

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

const mkDb = () => {
  const dir = mkdtempSync(join(tmpdir(), 'bv-consolidate-'));
  dirs.push(dir);
  return join(dir, 'state.sqlite');
};

const ev = (over: Partial<NormalizedEvent> = {}): NormalizedEvent => ({
  id: 'commit.authored:repo:1:commit:cccccccccccccccccccccccccccccccccccccccc',
  kind: 'commit.authored',
  occurredAt: '2026-11-20T12:00:00Z',
  sourceId: 'repo:1',
  updatedAt: '2026-11-20T12:00:00Z',
  ...over,
});

describe('consolidateIntoStore', () => {
  it('is idempotent (zero increment on repeat) and handles partition moves + backup/restore', async () => {
    const dbPath = mkDb();
    const fs = createSqliteFs(dbPath);
    const store = await openStore(fs, { owner: 'test', methodologyVersion: 'm1' });

    const first = await consolidateIntoStore(store, [ev()]);
    expect(first.commit?.added).toBe(1);
    const gen1 = store.manifest().generation;

    // Repeat identical batch -> zero increment, generation unchanged
    const repeat = await consolidateIntoStore(store, [ev()]);
    expect(repeat.commit).toBeNull();
    expect(store.manifest().generation).toBe(gen1);

    // Move occurredAt to next month -> removed from 2026-11, added to 2026-12
    const moved = await consolidateIntoStore(store, [
      ev({ occurredAt: '2026-12-01T00:10:00Z', updatedAt: '2026-12-01T00:10:00Z' }),
    ]);
    expect(moved.plan.partitionMoved).toBe(1);
    expect((await verifyIntegrity(store.fs, store)).ok).toBe(true);
    const loaded = await store.loadEvents();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.occurredAt).toBe('2026-12-01T00:10:00Z');

    // Backup and restore round-trip
    await createBackup(store.fs, 'pre-test');
    const conflictRes = await consolidateIntoStore(store, [
      ev({
        id: 'contribution.official:official:me:2026-12-02',
        kind: 'contribution.official',
        occurredAt: '2026-12-02T00:00:00Z',
        sourceId: 'official:me',
        updatedAt: '2026-12-02T00:00:00Z',
        day: '2026-12-02',
        count: 5,
      }),
      ev({
        id: 'contribution.official:official-public:me:2026-12-02',
        kind: 'contribution.official',
        occurredAt: '2026-12-02T00:00:00Z',
        sourceId: 'official-public:me',
        updatedAt: '2026-12-02T00:00:00Z',
        day: '2026-12-02',
        count: 3,
      }),
    ]);
    expect(conflictRes.conflicts.some((c) => c.kind === 'official-count')).toBe(true);
    expect(await store.fs.read('indexes/consolidation-conflicts.json')).not.toBeNull();
    expect(await store.loadEvents()).toHaveLength(2);
    await restoreBackup(store.fs, 'pre-test');
    await store.reload();
    expect(await store.loadEvents()).toHaveLength(1);
    expect((await verifyIntegrity(store.fs, store)).ok).toBe(true);

    await store.close();
    await fs.close?.();
  });

  it('recovers cleanly after a transactional failure during consolidation', async () => {
    const dbPath = mkDb();
    const fs1 = createSqliteFs(dbPath);
    const store1 = await openStore(fs1, { owner: 't1', methodologyVersion: 'm1' });
    await consolidateIntoStore(store1, [ev()]);
    const genBefore = store1.manifest().generation;
    await store1.close();
    await fs1.close?.();

    let armed = false;
    const fsFail = createSqliteFs(dbPath, {
      afterPrepare: async (_op, path) => {
        if (armed && path.startsWith('staging/')) {
          armed = false;
          throw new Error('simulated crash');
        }
      },
    });
    const storeFail = await openStore(fsFail, { owner: 't2', methodologyVersion: 'm1' });
    armed = true;
    await expect(
      consolidateIntoStore(storeFail, [
        ev({
          id: 'pr.created:repo:1:99',
          kind: 'pr.created',
          occurredAt: '2026-12-03T00:00:00Z',
          updatedAt: '2026-12-03T00:00:00Z',
        }),
      ]),
    ).rejects.toThrow('simulated crash');
    await storeFail.close();
    await fsFail.close?.();

    // Reopen and verify automatic recovery leaves prior committed state intact
    const fs2 = createSqliteFs(dbPath);
    const store2 = await openStore(fs2, { owner: 't3', methodologyVersion: 'm1' });
    expect(store2.manifest().generation).toBe(genBefore);
    expect(await store2.loadEvents()).toHaveLength(1);
    expect((await verifyIntegrity(store2.fs, store2)).ok).toBe(true);
    await store2.close();
    await fs2.close?.();
  });
});
