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
          sourceClass: 'own-personal',
        }),
        ev({
          id: 'pr.created:repo:1:99',
          kind: 'pr.created',
          occurredAt: '2026-12-03T00:00:00Z',
          sourceClass: 'org-authorized',
          updatedAt: '2026-12-03T01:00:00Z',
        }),
      ]),
    ).rejects.toThrow('simulated crash');
    await storeFail.close();
    await fsFail.close?.();

    // Reopen and verify automatic recovery leaves prior committed state AND conflicts index intact
    const fs2 = createSqliteFs(dbPath);
    const store2 = await openStore(fs2, { owner: 't3', methodologyVersion: 'm1' });
    expect(store2.manifest().generation).toBe(genBefore);
    expect(await store2.loadEvents()).toHaveLength(1);
    expect(await store2.fs.read('indexes/consolidation-conflicts.json')).toBeNull();
    expect((await verifyIntegrity(store2.fs, store2)).ok).toBe(true);
    await store2.close();
    await fs2.close?.();
  });

  it('persists cumulative conflicts across batches, blocks reopening promotion without proof, and stays atomic on failure', async () => {
    const dbPath = mkDb();
    const fs = createSqliteFs(dbPath);
    const store = await openStore(fs, { owner: 't-cum', methodologyVersion: 'm1' });

    const cId = 'commit.authored:repo:1:commit:ffffffffffffffffffffffffffffffffffffffff';
    // Batch 1: sourceClass conflict on repo:1 event
    const b1 = await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'own-personal', sourceRef: 'own:1' }),
      ev({
        id: cId,
        sourceClass: 'org-authorized',
        sourceRef: 'org:1',
        updatedAt: '2026-11-21T12:00:00Z',
      }),
    ]);
    expect(b1.durableConflicts.records.some((r) => r.id === cId && r.status === 'open')).toBe(true);

    // Batch 2: different conflict (official-count) + newer observation on cId without proof
    const b2 = await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'own-personal', updatedAt: '2026-11-25T12:00:00Z' }),
      ev({
        id: 'contribution.official:official:me:2026-12-04',
        kind: 'contribution.official',
        occurredAt: '2026-12-04T00:00:00Z',
        sourceId: 'official:me',
        updatedAt: '2026-12-04T00:00:00Z',
        day: '2026-12-04',
        count: 4,
      }),
      ev({
        id: 'contribution.official:official-public:me:2026-12-04',
        kind: 'contribution.official',
        occurredAt: '2026-12-04T00:00:00Z',
        sourceId: 'official-public:me',
        updatedAt: '2026-12-04T00:00:00Z',
        day: '2026-12-04',
        count: 2,
      }),
    ]);
    // Both Batch 1 and Batch 2 conflicts are preserved cumulatively
    expect(b2.durableConflicts.records.some((r) => r.id === cId && r.status === 'open')).toBe(true);
    expect(b2.durableConflicts.records.some((r) => r.kind === 'official-count')).toBe(true);
    const loadedC = (await store.loadEvents()).find((e) => e.id === cId);
    expect(loadedC?.['sourceClass']).toBe('unknown');

    // Explicit authorized proof resolves cId cleanly and updates durable status to 'resolved'
    const b3 = await consolidateIntoStore(store, [], {
      resolvedConflicts: new Map([
        [
          cId,
          {
            sourceClass: 'own-personal',
            sourceRef: 'own:1',
            authorized: true,
            reason: 'verified-repo-owner',
          },
        ],
      ]),
    });
    expect(
      b3.durableConflicts.records
        .filter((r) => r.id === cId)
        .every((r) => r.status === 'resolved' && r.resolution?.authorized === true),
    ).toBe(true);
    expect((await store.loadEvents()).find((e) => e.id === cId)?.['sourceClass']).toBe(
      'own-personal',
    );

    // Repeat with same proof -> idempotent commit: null
    const gen3 = store.manifest().generation;
    const b3Repeat = await consolidateIntoStore(store, [], {
      resolvedConflicts: new Map([
        [
          cId,
          {
            sourceClass: 'own-personal',
            sourceRef: 'own:1',
            authorized: true,
            reason: 'verified-repo-owner',
          },
        ],
      ]),
    });
    expect(b3Repeat.commit).toBeNull();
    expect(store.manifest().generation).toBe(gen3);

    await store.close();
    await fs.close?.();
  });

  it('excludes sourceClass unknown and third-party for both account:* and repo:* in projection', async () => {
    const { selectDisclosable } = await import('@byetevinn/metrics');
    const { accountEventFilter } = await import('../../state/state-cache.js');
    const disclosed = new Set(['account:me', 'repo:1']);
    const filter = accountEventFilter({ allowOwnPersonal: true });
    const events: NormalizedEvent[] = [
      ev({
        id: 'commit.authored:repo:1:commit:1111111111111111111111111111111111111111',
        sourceClass: 'unknown',
      }),
      ev({
        id: 'commit.authored:repo:1:commit:2222222222222222222222222222222222222222',
        sourceClass: 'third-party',
      }),
      ev({ id: 'commit.authored:repo:1:commit:3333333333333333333333333333333333333333' }),
      ev({
        id: 'commit.authored:account:me:commit:4444444444444444444444444444444444444444',
        sourceId: 'account:me',
        sourceClass: 'unknown',
      }),
      ev({
        id: 'commit.authored:account:me:commit:5555555555555555555555555555555555555555',
        sourceId: 'account:me',
        sourceClass: 'own-personal',
      }),
    ];
    const kept = selectDisclosable(events, disclosed, filter);
    expect(kept.map((e) => e.id.slice(-4))).toEqual(['3333', '5555']);
    // Even without eventFilter, selectDisclosable never leaks unknown or third-party
    expect(selectDisclosable(events, disclosed).map((e) => e.id.slice(-4))).toEqual([
      '3333',
      '5555',
    ]);
  });

  it('fails closed on corrupt conflict index and preserves distinct evidences/resolutions without repeat growth (F-A)', async () => {
    const dbPath = mkDb();
    const fs = createSqliteFs(dbPath);
    const store = await openStore(fs, { owner: 't-fa', methodologyVersion: 'm1' });

    const cId = 'commit.authored:repo:1:commit:9999999999999999999999999999999999999999';
    await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'unknown', updatedAt: '2026-11-20T12:00:00Z' }),
    ]);
    const genBeforeCorrupt = store.manifest().generation;

    // Corrupt JSON index -> rejects fail-closed with STATE_CORRUPT, no promotion, no partial commit
    await store.fs.writeAtomic('indexes/consolidation-conflicts.json', '{corrupt-json');
    await expect(
      consolidateIntoStore(store, [
        ev({ id: cId, sourceClass: 'own-personal', updatedAt: '2026-11-21T12:00:00Z' }),
      ]),
    ).rejects.toThrow(/unreadable|STATE_CORRUPT/i);
    expect(store.manifest().generation).toBe(genBeforeCorrupt);
    expect((await store.loadEvents()).find((e) => e.id === cId)?.['sourceClass']).toBe('unknown');

    // Invalid schema (resolved without authorized proof) -> rejects fail-closed
    await store.fs.writeAtomic(
      'indexes/consolidation-conflicts.json',
      JSON.stringify({
        version: 1,
        equivalence: { resolved: 0, unmatchedLegacy: 0, ambiguous: 0 },
        records: [{ id: cId, kind: 'source-class', status: 'resolved', detail: 'bad' }],
      }),
    );
    await expect(
      consolidateIntoStore(store, [
        ev({ id: cId, sourceClass: 'own-personal', updatedAt: '2026-11-21T12:00:00Z' }),
      ]),
    ).rejects.toThrow(/invalid|STATE_CORRUPT/i);

    // Valid legacy format migrates cleanly and preserves distinct evidences across batches
    await store.fs.writeAtomic(
      'indexes/consolidation-conflicts.json',
      JSON.stringify({
        equivalence: { resolved: 0, unmatchedLegacy: 0, ambiguous: 0 },
        conflicts: [
          {
            id: cId,
            kind: 'source-class',
            detail: 'initial conflict',
            evidence: { batch: 1 },
          },
        ],
      }),
    );
    const rBatch2 = await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'org-authorized', updatedAt: '2026-11-22T12:00:00Z' }),
    ]);
    const rec = rBatch2.durableConflicts.records.find((r) => r.id === cId);
    expect(rec?.status).toBe('open');
    expect(rec?.distinctEvidences).toHaveLength(2);

    // Identical repeat after state settles -> commit: null, zero growth
    await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'org-authorized', updatedAt: '2026-11-22T12:00:00Z' }),
    ]);
    const genSettled = store.manifest().generation;
    const rRepeat = await consolidateIntoStore(store, [
      ev({ id: cId, sourceClass: 'org-authorized', updatedAt: '2026-11-22T12:00:00Z' }),
    ]);
    expect(rRepeat.commit).toBeNull();
    expect(store.manifest().generation).toBe(genSettled);

    await store.close();
    await fs.close?.();
  });
});
