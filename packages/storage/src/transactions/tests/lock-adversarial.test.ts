import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackup, restoreBackup } from '../../maintenance/backup.js';
import { createNodeFs } from '../../filesystem/fs.js';
import { createMemoryObjectStore, createRemoteFs } from '../../filesystem/remote.js';
import { createSqliteFs } from '../../filesystem/sqlite.js';
import {
  acquireLock,
  assertAtomicCrossKeyFencing,
  fenceFs,
  hasAtomicCrossKeyFencing,
  LEASE_TTL_MS,
} from '../lock.js';

const MIN = 60_000;
let dir = '';
afterEach(async () => dir && (await rm(dir, { recursive: true, force: true })));

const deferred = () => {
  let go!: () => void;
  const wait = new Promise<void>((r) => (go = r));
  return { wait, go };
};
const code = async (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'NONE',
    (e: { code?: string }) => e.code ?? 'ERR',
  );

describe('F49 adversarial interleavings (real filesystem, controlled lease clock)', () => {
  it('a writer suspended while preparing a write cannot publish it after a new owner took over', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 1_000_000;
    const gate = deferred();
    const reached = deferred();
    let paused = false;
    // Only A's adapter pauses: right after the invisible temp file exists, before the check.
    const aRaw = createNodeFs(dir, {
      afterPrepare: async (_op, path) => {
        if (path === 'state/x.json' && !paused) {
          paused = true;
          reached.go();
          await gate.wait;
        }
      },
    });
    const bRaw = createNodeFs(dir);
    const a = await acquireLock(aRaw, 'a', () => t);
    const aWrite = code(fenceFs(aRaw, a).writeAtomic('state/x.json', 'from-A'));
    await reached.wait; // A passed its early check and is now frozen mid-preparation
    // A is frozen past the whole lease; B takes the expired lease and writes its own state.
    t += LEASE_TTL_MS + MIN;
    const b = await acquireLock(bRaw, 'b', () => t);
    await fenceFs(bRaw, b).writeAtomic('state/x.json', 'from-B');
    gate.go();
    expect(await aWrite).toBe('LOCK_LOST');
    expect(await bRaw.read('state/x.json')).toBe('from-B');
    expect(await readdir(join(dir, 'state'))).toEqual(['x.json']); // A's temp file was discarded
    expect(b.epoch()).toBeGreaterThan(a.epoch());
  });

  it('the same holds for remove, rename and exclusive create by the old owner', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 5;
    const fs = createNodeFs(dir);
    const a = await acquireLock(fs, 'a', () => t);
    const stale = fenceFs(fs, a);
    await stale.writeAtomic('keep.json', 'ok');
    t += LEASE_TTL_MS + MIN;
    await acquireLock(fs, 'b', () => t);
    expect(await code(stale.remove('keep.json'))).toBe('LOCK_LOST');
    expect(await code(stale.rename('keep.json', 'moved.json'))).toBe('LOCK_LOST');
    expect(await code(stale.createExclusive('new.json', 'x'))).toBe('LOCK_LOST');
    expect(await fs.read('keep.json')).toBe('ok');
    expect(await fs.list('')).not.toContain('moved.json');
  });

  it('a late release by the old owner never removes the new lease', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 5;
    const fs = createNodeFs(dir);
    const a = await acquireLock(fs, 'a', () => t);
    t += LEASE_TTL_MS + MIN;
    const b = await acquireLock(fs, 'b', () => t);
    await a.release(); // A resumes and releases "its" lock
    await b.assertHeld(); // B still holds it
    expect(await code(acquireLock(fs, 'c', () => t))).toBe('LOCKED');
    expect(await code(a.renew())).toBe('LOCK_LOST');
  });

  it('renewal racing a takeover of an expired lease has exactly one winner', async () => {
    for (let i = 0; i < 20; i++) {
      dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
      let t = 5;
      const fs = createNodeFs(dir);
      const a = await acquireLock(fs, 'a', () => t);
      t += LEASE_TTL_MS + MIN;
      const [renew, take] = await Promise.all([
        code(a.renew()),
        code(acquireLock(fs, 'b', () => t)),
      ]);
      expect([renew, take].filter((r) => r === 'NONE')).toHaveLength(1);
      await rm(dir, { recursive: true, force: true });
    }
    dir = '';
  });

  it('a restore attempted by a holder that lost the lease writes nothing', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 5;
    const fs = createNodeFs(dir);
    const a = await acquireLock(fs, 'a', () => t);
    const stale = fenceFs(fs, a);
    await stale.writeAtomic('manifest.json', '{}');
    await createBackup(stale, 'b1').catch(() => undefined);
    t += LEASE_TTL_MS + MIN;
    await acquireLock(fs, 'b', () => t);
    const before = await fs.read('manifest.json');
    expect(await code(restoreBackup(stale, 'b1'))).not.toBe('NONE');
    expect(await fs.read('manifest.json')).toBe(before);
  });

  it('a holder renews itself before a write once a third of the lease is gone, and keeps the epoch rising', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 5;
    const fs = createNodeFs(dir);
    const a = await acquireLock(fs, 'a', () => t);
    const e0 = a.epoch();
    t += LEASE_TTL_MS / 3 + 1;
    await fenceFs(fs, a).writeAtomic('x.json', '1');
    expect(a.epoch()).toBeGreaterThan(e0);
    expect(await code(acquireLock(fs, 'b', () => t + LEASE_TTL_MS - MIN))).toBe('LOCKED');
  });

  it('proves the residual post-precommit syscall window on POSIX rename and fail-closed capability check', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    let t = 1_000_000;
    const gate = deferred();
    const reached = deferred();
    let paused = false;
    const aRaw = createNodeFs(dir, {
      afterPrecommit: async (op, path) => {
        if (op === 'writeAtomic' && path === 'state/x.json' && !paused) {
          paused = true;
          reached.go();
          await gate.wait;
        }
      },
    });
    expect(hasAtomicCrossKeyFencing(aRaw)).toBe(false);
    expect(() => assertAtomicCrossKeyFencing(aRaw)).toThrow(/FENCING_UNSUPPORTED/);

    const bRaw = createNodeFs(dir);
    const a = await acquireLock(aRaw, 'a', () => t);
    const aWrite = fenceFs(aRaw, a).writeAtomic('state/x.json', 'from-A');
    await reached.wait; // A already passed precommit and is frozen right before rename()
    t += LEASE_TTL_MS + MIN;
    const b = await acquireLock(bRaw, 'b', () => t);
    await fenceFs(bRaw, b).writeAtomic('state/x.json', 'from-B');
    gate.go();
    await aWrite;
    // POSIX rename() is unconditional: this reproduces the exact structural limit documented for F49.
    expect(await bRaw.read('state/x.json')).toBe('from-A');
  });

  it('ObjectStore ifVersion CAS blocks a stale writer on the same key even after precommit', async () => {
    const store = createMemoryObjectStore();
    const raw = createRemoteFs(store);
    expect(hasAtomicCrossKeyFencing(raw)).toBe(false);
    expect(() => assertAtomicCrossKeyFencing(raw)).toThrow(/FENCING_UNSUPPORTED/);

    let t = 1_000_000;
    const a = await acquireLock(raw, 'a', () => t);
    const bFs = fenceFs(raw, a);
    await bFs.writeAtomic('state/x.json', 'v1');

    // Simulate A reading version v1 and pausing before store.put while B takes over and writes v2.
    const cur = await store.get('state/x.json');
    t += LEASE_TTL_MS + MIN;
    const b = await acquireLock(raw, 'b', () => t);
    await fenceFs(raw, b).writeAtomic('state/x.json', 'v2-from-B');
    const res = await store.put('state/x.json', 'v2-from-A', { ifVersion: cur?.version ?? null });
    expect(res).toBe('conflict');
    expect(await raw.read('state/x.json')).toBe('v2-from-B');
  });

  it('SQLite BEGIN IMMEDIATE fencing blocks stale writer even after precommit passes', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-adv-'));
    const dbPath = join(dir, 'state.sqlite');
    let t = 1_000_000;
    const gate = deferred();
    const reached = deferred();
    let paused = false;
    const aRaw = createSqliteFs(dbPath, {
      afterPrecommit: async (op, path) => {
        if (op === 'writeAtomic' && path === 'state/x.json' && !paused) {
          paused = true;
          reached.go();
          await gate.wait;
        }
      },
    });
    expect(hasAtomicCrossKeyFencing(aRaw)).toBe(true);
    const bRaw = createSqliteFs(dbPath);
    try {
      const a = await acquireLock(aRaw, 'a', () => t);
      const aWrite = fenceFs(aRaw, a).writeAtomic('state/x.json', 'from-A');
      await reached.wait; // A already passed async precommit and is frozen right before BEGIN IMMEDIATE
      t += LEASE_TTL_MS + MIN;
      const b = await acquireLock(bRaw, 'b', () => t);
      await fenceFs(bRaw, b).writeAtomic('state/x.json', 'from-B');
      gate.go();
      await expect(aWrite).rejects.toThrow(/LOCK_LOST/);
      expect(await bRaw.read('state/x.json')).toBe('from-B');
    } finally {
      await aRaw.close?.();
      await bRaw.close?.();
    }
  });
});
