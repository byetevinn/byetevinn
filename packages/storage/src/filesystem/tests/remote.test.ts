import { describe, expect, it } from 'vitest';
import {
  createMemoryObjectStore,
  createRemoteFs,
  openStore,
  StateError,
  verifyIntegrity,
} from '../../index.js';

const T0 = Date.parse('2026-03-01T00:00:00Z');
const ev = (id: string, at: string) => ({ id, occurredAt: at, updatedAt: at });

describe('remote state adapter (fake object store)', () => {
  it('runs the whole store on an object store: commit, reopen, integrity, single writer', async () => {
    const backend = createMemoryObjectStore();
    const fs = createRemoteFs(backend);
    const s = await openStore(fs, { owner: 'a', methodologyVersion: 'm1', now: () => T0 });
    await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z'), ev('b', '2026-02-10T10:00:00Z')] });
    await expect(
      openStore(createRemoteFs(backend), {
        owner: 'b',
        methodologyVersion: 'm1',
        now: () => T0 + 1,
      }),
    ).rejects.toBeInstanceOf(StateError);
    await s.close();
    const again = await openStore(createRemoteFs(backend), {
      owner: 'c',
      methodologyVersion: 'm1',
      now: () => T0 + 2,
    });
    expect((await again.loadEvents()).map((e) => e.id)).toEqual(['a', 'b']);
    expect((await verifyIntegrity(fs, again)).ok).toBe(true);
    expect([...backend.objects.keys()].some((k) => k.startsWith('staging/'))).toBe(false);
  });
  it('conditional writes: exclusive creation and optimistic replacement', async () => {
    const fs = createRemoteFs(createMemoryObjectStore());
    expect(await fs.createExclusive('x', '1')).toBe(true);
    expect(await fs.createExclusive('x', '2')).toBe(false);
    await fs.writeAtomic('x', '3');
    expect(await fs.read('x')).toBe('3');
    await fs.writeAtomic('d/y', '1');
    expect(await fs.list('d')).toEqual(['y']);
    await fs.remove('d');
    expect(await fs.list('d')).toEqual([]);
  });
  it('recovers an interrupted commit on a remote backend like on disk', async () => {
    const backend = createMemoryObjectStore();
    let ops = 0;
    const crash = (n: number) => {
      const inner = createRemoteFs(backend);
      const tick = () => {
        if (++ops === n) throw new Error('simulated crash');
      };
      return {
        ...inner,
        writeAtomic: async (p: string, d: string) => (tick(), inner.writeAtomic(p, d)),
        rename: async (a: string, b: string) => (tick(), inner.rename(a, b)),
        remove: async (p: string) => (tick(), inner.remove(p)),
      };
    };
    for (let n = 1; n <= 12; n++) {
      backend.objects.clear();
      ops = 0;
      const s = await openStore(crash(n), { owner: 'p', methodologyVersion: 'm1', now: () => T0 });
      await s.commit({ events: [ev('a', '2026-01-10T10:00:00Z')] }).catch(() => undefined);
      const r = await openStore(createRemoteFs(backend), {
        owner: 'r',
        methodologyVersion: 'm1',
        now: () => T0 + 20 * 60_000,
      });
      expect([0, 1], `crash at ${n}`).toContain((await r.loadEvents()).length);
      expect((await verifyIntegrity(createRemoteFs(backend), r)).ok, `crash at ${n}`).toBe(true);
    }
  });
});
