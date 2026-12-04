import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore, verifyIntegrity, type StateFs } from '../../index.js';

const T0 = Date.parse('2026-03-01T00:00:00Z');
const LATER = T0 + 31 * 60_000; // past the lease: the "crashed" process no longer holds the lock

/** Throws on the n-th mutating operation, simulating a process dying between steps. */
function crashAt(inner: StateFs & { files: Map<string, string> }, n: number) {
  let ops = 0;
  const tick = (): void => {
    if (++ops === n) throw new Error('simulated crash');
  };
  const fs: StateFs = {
    read: (p) => inner.read(p),
    list: (d) => inner.list(d),
    createExclusive: (p, d) => inner.createExclusive(p, d),
    swap: (p, e, d) => inner.swap(p, e, d),
    writeAtomic: async (p, d) => (tick(), inner.writeAtomic(p, d)),
    rename: async (a, b) => (tick(), inner.rename(a, b)),
    remove: async (p) => (tick(), inner.remove(p)),
  };
  return { fs, ops: () => ops };
}

const events = [
  { id: 'a', occurredAt: '2026-01-10T10:00:00Z', updatedAt: '2026-01-10T10:00:00Z' },
  { id: 'b', occurredAt: '2026-02-10T10:00:00Z', updatedAt: '2026-02-10T10:00:00Z' },
];
const checkpoint = {
  collector: 'commits',
  sourceId: 'repo:1',
  state: 'running' as const,
  lastRunAt: '2026-03-01T00:00:00Z',
  lastSuccessAt: null,
  cursor: 'NEW',
  window: null,
  coveredThrough: null,
  gaps: [],
  schemaVersion: 1,
  methodologyVersion: 'm1',
};

describe('commit protocol: interruption at every step', () => {
  it('always recovers to the old state or the complete new state, never a mix', async () => {
    // Count the mutating steps of a clean run.
    const probe = createMemoryFs();
    const clean = crashAt(probe, Number.POSITIVE_INFINITY);
    const s0 = await openStore(clean.fs, { owner: 'p', methodologyVersion: 'm1', now: () => T0 });
    await s0.commit({ events, checkpoints: [checkpoint] });
    const total = clean.ops();
    expect(total).toBeGreaterThan(5);

    for (let n = 1; n <= total; n++) {
      const mem = createMemoryFs();
      const crashing = crashAt(mem, n);
      const s = await openStore(crashing.fs, {
        owner: 'p',
        methodologyVersion: 'm1',
        now: () => T0,
      });
      await expect(s.commit({ events, checkpoints: [checkpoint] })).rejects.toThrow(
        'simulated crash',
      );

      const recovered = await openStore(mem, {
        owner: 'r',
        methodologyVersion: 'm1',
        now: () => LATER,
      });
      const ids = (await recovered.loadEvents()).map((e) => e.id);
      const cursor = (await recovered.loadCheckpoint('commits', 'repo:1'))?.cursor ?? null;
      // Checkpoint advances if and only if its events are persisted.
      expect(cursor === 'NEW', `step ${n}`).toBe(ids.length === 2);
      expect([0, 2], `step ${n}`).toContain(ids.length);
      expect((await verifyIntegrity(mem, recovered)).ok, `step ${n}`).toBe(true);
      expect(mem.files.has('journal/pending.json')).toBe(false);
      expect([...mem.files.keys()].some((k) => k.startsWith('staging/'))).toBe(false);

      // Resuming is lossless and duplicate-free.
      await recovered.commit({ events, checkpoints: [checkpoint] });
      expect((await recovered.loadEvents()).map((e) => e.id)).toEqual(['a', 'b']);
    }
  });

  it('a second commit after a crash on top of existing data keeps prior events', async () => {
    const mem = createMemoryFs();
    const first = await openStore(mem, { owner: 'p', methodologyVersion: 'm1', now: () => T0 });
    await first.commit({ events: [events[0]!] });
    await first.close();
    const crashing = crashAt(mem, 4);
    const s = await openStore(crashing.fs, {
      owner: 'p',
      methodologyVersion: 'm1',
      now: () => T0 + 1,
    });
    await expect(s.commit({ events: [events[1]!], checkpoints: [checkpoint] })).rejects.toThrow();
    const r = await openStore(mem, { owner: 'r', methodologyVersion: 'm1', now: () => LATER });
    expect((await r.loadEvents()).map((e) => e.id)).toContain('a');
  });

  it('ignores leftover temporary files from a torn write', async () => {
    const mem = createMemoryFs();
    mem.files.set('events/2026/01.json.abc.tmp', '{"half');
    const s = await openStore(mem, { owner: 'p', methodologyVersion: 'm1', now: () => T0 });
    expect(await s.loadEvents()).toEqual([]);
  });
});
