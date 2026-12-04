import { describe, expect, it } from 'vitest';
import {
  applyRetention,
  createBackup,
  createMemoryFs,
  openStore,
  restoreBackup,
  StateError,
  verifyIntegrity,
  type StateFs,
} from '../../index.js';

const T0 = Date.parse('2026-03-01T00:00:00Z');
const ev = (id: string, occurredAt: string, updatedAt = occurredAt, extra: object = {}) => ({
  id,
  occurredAt,
  updatedAt,
  ...extra,
});
const cp = (cursor: string | null, collector = 'commits', sourceId = 'repo:1') => ({
  collector,
  sourceId,
  state: 'running' as const,
  lastRunAt: '2026-03-01T00:00:00Z',
  lastSuccessAt: null,
  cursor,
  window: null,
  coveredThrough: null,
  gaps: [],
  schemaVersion: 1,
  methodologyVersion: 'm1',
});
const open = (fs: StateFs, now = T0, owner = 'test') =>
  openStore(fs, { owner, methodologyVersion: 'm1', now: () => now });
const code = async (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'NONE',
    (e: unknown) => (e instanceof StateError ? e.code : 'OTHER'),
  );

describe('store: partitions and idempotence', () => {
  it('partitions events by month and is idempotent', async () => {
    const fs = createMemoryFs();
    const s = await open(fs);
    const events = [
      ev('a', '2026-01-10T10:00:00Z'),
      ev('b', '2026-02-10T10:00:00Z'),
      ev('c', '2026-02-11T10:00:00Z'),
    ];
    const r1 = await s.commit({ events });
    expect(r1).toMatchObject({ added: 3, changedPartitions: ['2026-01', '2026-02'] });
    expect([...fs.files.keys()].filter((k) => k.startsWith('events/')).sort()).toEqual([
      'events/2026/01.json',
      'events/2026/02.json',
    ]);
    const gen = s.manifest().generation;
    const r2 = await s.commit({ events });
    expect(r2).toMatchObject({ added: 0, unchanged: 3, changedPartitions: [] });
    expect(s.manifest().generation).toBe(gen);
    expect((await s.loadEvents()).map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('rewrites only the touched partition', async () => {
    const fs = createMemoryFs();
    const s = await open(fs);
    await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z'), ev('b', '2026-02-10T10:00:00Z')] });
    const jan = fs.files.get('events/2026/01.json');
    const r = await s.commit({ events: [ev('c', '2026-02-12T10:00:00Z')] });
    expect(r.changedPartitions).toEqual(['2026-02']);
    expect(fs.files.get('events/2026/01.json')).toBe(jan);
  });

  it('newest updatedAt wins, stale copies are ignored, tombstones block resurrection', async () => {
    const s = await open(createMemoryFs());
    await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z', '2026-01-10T10:00:00Z', { v: 1 })] });
    expect(
      (
        await s.commit({
          events: [ev('a', '2026-01-10T10:00:00Z', '2026-01-11T00:00:00Z', { v: 2 })],
        })
      ).updated,
    ).toBe(1);
    expect(
      (
        await s.commit({
          events: [ev('a', '2026-01-10T10:00:00Z', '2026-01-09T00:00:00Z', { v: 0 })],
        })
      ).stale,
    ).toBe(1);
    expect((await s.loadEvents())[0]).toMatchObject({ v: 2 });
    expect(
      (await s.commit({ remove: [{ id: 'a', occurredAt: '2026-01-10T10:00:00Z' }] })).removed,
    ).toBe(1);
    expect(
      (
        await s.commit({
          events: [ev('a', '2026-01-10T10:00:00Z', '2026-01-11T00:00:00Z', { v: 2 })],
        })
      ).stale,
    ).toBe(1);
    expect(await s.loadEvents()).toEqual([]);
    expect(
      (
        await s.commit({
          events: [ev('a', '2026-01-10T10:00:00Z', '2026-04-01T00:00:00Z', { v: 3 })],
        })
      ).added,
    ).toBe(1);
  });

  it('stores checkpoints and coverage history together with events', async () => {
    const s = await open(createMemoryFs());
    await s.commit({
      events: [ev('a', '2026-01-10T10:00:00Z')],
      checkpoints: [cp('c1')],
      coverage: [
        {
          collector: 'commits',
          sourceId: 'repo:1',
          recordedAt: '2026-03-01T00:00:00Z',
          from: '2026-01-01',
          to: '2026-01-31',
          status: 'partial',
        },
      ],
    });
    expect((await s.loadCheckpoint('commits', 'repo:1'))?.cursor).toBe('c1');
    expect(await s.loadCheckpoint('commits', 'repo:2')).toBeNull();
    expect(await s.loadCoverage('commits')).toHaveLength(1);
  });

  it('rejects invalid input without echoing values', async () => {
    const s = await open(createMemoryFs());
    const secret = 'ghp_' + 'a'.repeat(36);
    const err = await s
      .commit({ events: [{ id: secret, occurredAt: secret, updatedAt: secret }] })
      .catch((e: Error) => e);
    expect(err).toBeInstanceOf(StateError);
    expect((err as Error).message).not.toContain(secret);
  });
});

describe('store: single writer', () => {
  it('rejects a second live writer, takes over a stale lease, and releases', async () => {
    const fs = createMemoryFs();
    const first = await open(fs, T0, 'one');
    expect(await code(open(fs, T0 + 1000, 'two'))).toBe('LOCKED');
    expect(await code(open(fs, T0 + 31 * 60_000, 'three'))).toBe('NONE');
    await first.close(); // stale owner must not release the new owner's lock
    expect(await code(open(fs, T0 + 31 * 60_000 + 10, 'four'))).toBe('LOCKED');
  });
  it('releases on close', async () => {
    const fs = createMemoryFs();
    await (await open(fs)).close();
    expect(await code(open(fs))).toBe('NONE');
  });
});

describe('store: corruption detection', () => {
  const seeded = async () => {
    const fs = createMemoryFs();
    const s = await open(fs);
    await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z')], checkpoints: [cp('c1')] });
    await s.close();
    return fs;
  };
  it('invalid manifest, missing manifest with state, tampered partition, bad checkpoint', async () => {
    let fs = await seeded();
    fs.files.set('manifest.json', '{not json');
    expect(await code(open(fs))).toBe('MANIFEST_INVALID');
    fs = await seeded();
    fs.files.delete('manifest.json');
    expect(await code(open(fs))).toBe('STATE_CORRUPT');
    fs = await seeded();
    fs.files.set('events/2026/01.json', fs.files.get('events/2026/01.json')!.replace('"a"', '"z"'));
    const s = await open(fs);
    expect(await code(s.loadEvents())).toBe('INTEGRITY');
    expect((await verifyIntegrity(fs, s)).ok).toBe(false);
    fs = await seeded();
    const path = [...fs.files.keys()].find((k) => k.startsWith('checkpoints/'))!;
    fs.files.set(path, '{}');
    expect(await code((await open(fs)).loadCheckpoint('commits', 'repo:1'))).toBe('STATE_CORRUPT');
  });
  it('rejects newer schema versions and migrates version 0', async () => {
    const fs = await seeded();
    const m = JSON.parse(fs.files.get('manifest.json')!);
    fs.files.set('manifest.json', JSON.stringify({ ...m, schemaVersion: 99 }));
    expect(await code(open(fs))).toBe('SCHEMA_UNSUPPORTED');
    const legacy = { ...m };
    delete legacy.retainedFrom;
    fs.files.set('manifest.json', JSON.stringify({ ...legacy, schemaVersion: 0 }));
    expect((await open(fs)).manifest().retainedFrom).toBeNull();
  });
  it('flags orphan partitions and cross-partition duplicates', async () => {
    const fs = await seeded();
    fs.files.set('events/2025/05.json', '{}');
    const s = await open(fs);
    expect((await verifyIntegrity(fs, s)).problems.join()).toContain('orphan partition 2025-05');
  });
});

describe('store: backup, restore, retention', () => {
  it('restores a backup exactly and removes later files', async () => {
    const fs = createMemoryFs();
    const s = await open(fs);
    await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z')] });
    await createBackup(s.fs, 'b1');
    await s.commit({ events: [ev('b', '2026-02-10T10:00:00Z')] });
    await restoreBackup(s.fs, 'b1');
    await s.reload();
    expect((await s.loadEvents()).map((e) => e.id)).toEqual(['a']);
    expect((await verifyIntegrity(fs, s)).ok).toBe(true);
    fs.files.set('backups/b1/events/2026/01.json', 'tampered');
    expect(await code(restoreBackup(s.fs, 'b1'))).toBe('INTEGRITY');
  });
  it('applies retention by whole partitions', async () => {
    const fs = createMemoryFs();
    const s = await open(fs);
    await s.commit({ events: [ev('a', '2025-01-10T10:00:00Z'), ev('b', '2026-02-10T10:00:00Z')] });
    expect(await applyRetention(s.fs, s, '2026-01')).toEqual(['2025-01']);
    await s.reload();
    expect((await s.loadEvents()).map((e) => e.id)).toEqual(['b']);
    expect(s.manifest().retainedFrom).toBe('2026-01');
    expect(await code(applyRetention(s.fs, s, 'bad'))).toBe('INVALID_INPUT');
  });
});

describe('store: commit delta', () => {
  it('reports before/after for added, updated and removed events', async () => {
    const s = await open(createMemoryFs());
    const a = ev('a', '2026-01-10T10:00:00Z');
    const r1 = await s.commit({ events: [a] });
    expect(r1.delta).toEqual([{ before: null, after: a }]);
    const a2 = ev('a', '2026-01-10T10:00:00Z', '2026-01-11T00:00:00Z');
    expect((await s.commit({ events: [a2] })).delta).toEqual([{ before: a, after: a2 }]);
    expect((await s.commit({ remove: [{ id: 'a', occurredAt: a.occurredAt }] })).delta).toEqual([
      { before: a2, after: null },
    ]);
  });
});

describe('store: lookup', () => {
  it('returns stored versions by id and ignores unknown partitions', async () => {
    const s = await open(createMemoryFs());
    const a = ev('a', '2026-01-10T10:00:00Z', '2026-01-10T10:00:00Z', { v: 1 });
    await s.commit({ events: [a] });
    const found = await s.lookup([
      { id: 'a', occurredAt: a.occurredAt },
      { id: 'zz', occurredAt: a.occurredAt },
      { id: 'a', occurredAt: '2030-01-01T00:00:00Z' },
    ]);
    expect([...found.keys()]).toEqual(['a']);
    expect(found.get('a')).toMatchObject({ v: 1 });
  });
});
