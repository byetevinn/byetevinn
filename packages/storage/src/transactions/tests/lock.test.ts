import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '../../filesystem/fs.js';
import { createMemoryObjectStore, createRemoteFs } from '../../filesystem/remote.js';
import type { StateFs } from '../../filesystem/fs.js';
import { acquireLock, fenceFs, LEASE_TTL_MS, withStateLock } from '../lock.js';
import { commitFiles } from '../txn.js';

const MIN = 60_000;
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'NONE',
    (e: { code?: string }) => e.code ?? 'ERR',
  );

describe.each([
  ['memory', () => createMemoryFs() as StateFs],
  ['remote CAS', () => createRemoteFs(createMemoryObjectStore())],
])('F49 lease (%s)', (_name, make) => {
  it('the lease outlives the 20 min workflow and is renewable', () => {
    expect(LEASE_TTL_MS).toBeGreaterThan(20 * MIN);
  });

  it('a run longer than the original TTL keeps the lock by renewing', async () => {
    const fs = make();
    let t = 0;
    const a = await acquireLock(fs, 'a', () => t);
    for (let i = 0; i < 6; i++) {
      t += 25 * MIN; // 150 min in total, each step below the TTL
      await a.renew();
    }
    expect(await code(acquireLock(fs, 'b', () => t + MIN))).toBe('LOCKED');
  });

  it('a stale holder is rejected after takeover and cannot write or release the new lock', async () => {
    const fs = make();
    let t = 0;
    const old = await acquireLock(fs, 'old', () => t);
    const oldFs = fenceFs(fs, old);
    t += LEASE_TTL_MS + MIN;
    const fresh = await acquireLock(fs, 'fresh', () => t);
    expect(fresh.token).not.toBe(old.token);
    expect(await code(oldFs.writeAtomic('events/x.json', '{}'))).toBe('LOCK_LOST');
    expect(await fs.read('events/x.json')).toBeNull();
    expect(await code(commitFiles(oldFs, [['a.json', '1']]))).toBe('LOCK_LOST');
    expect(await code(old.renew())).toBe('LOCK_LOST');
    await old.release(); // must not drop the fresh lease
    expect(await code(acquireLock(fs, 'third', () => t + MIN))).toBe('LOCKED');
    await fresh.assertHeld();
  });

  it('concurrent recovery of an expired lease has exactly one winner', async () => {
    const fs = make();
    let t = 0;
    await acquireLock(fs, 'dead', () => t);
    t += LEASE_TTL_MS + MIN;
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => code(acquireLock(fs, `c${i}`, () => t))),
    );
    expect(results.filter((r) => r === 'NONE')).toHaveLength(1);
    expect(results.filter((r) => r === 'LOCKED')).toHaveLength(5);
  });

  it('an unreadable lock is recovered like an expired one, still atomically', async () => {
    const fs = make();
    await fs.writeAtomic('lock/000000000001.json', 'garbage');
    const [a, b] = await Promise.all([
      code(acquireLock(fs, 'a', () => 0)),
      code(acquireLock(fs, 'b', () => 0)),
    ]);
    expect([a, b].sort()).toEqual(['LOCKED', 'NONE']);
  });

  it('a lost lock (file removed) rejects the next write', async () => {
    const fs = make();
    const lock = await acquireLock(fs, 'a', () => 0);
    await fs.remove('lock/000000000001.json');
    expect(await code(fenceFs(fs, lock).writeAtomic('x.json', '1'))).toBe('LOCK_LOST');
  });

  it('maintenance tasks hold the lease and release it', async () => {
    const fs = make();
    await withStateLock(
      fs,
      'm',
      () => 0,
      async (f) => {
        expect(await code(acquireLock(fs, 'other', () => 1))).toBe('LOCKED');
        await f.writeAtomic('x.json', '1');
      },
    );
    expect(await code(acquireLock(fs, 'other', () => 2))).toBe('NONE');
  });
});
