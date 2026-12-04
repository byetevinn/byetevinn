import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createNodeFs, openStore, StateError } from '../../index.js';

let dir = '';
afterEach(async () => dir && (await rm(dir, { recursive: true, force: true })));

describe('node filesystem adapter', () => {
  it('persists across reopen, leaves no temp files, and refuses a second writer', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-state-'));
    const fs = createNodeFs(dir);
    const s = await openStore(fs, { owner: 'a', methodologyVersion: 'm1', now: () => Date.now() });
    await s.commit({
      events: [{ id: 'e1', occurredAt: '2026-01-10T10:00:00Z', updatedAt: '2026-01-10T10:00:00Z' }],
    });
    await expect(
      openStore(createNodeFs(dir), { owner: 'b', methodologyVersion: 'm1' }),
    ).rejects.toBeInstanceOf(StateError);
    await s.close();
    const again = await openStore(createNodeFs(dir), { owner: 'c', methodologyVersion: 'm1' });
    expect((await again.loadEvents()).map((e) => e.id)).toEqual(['e1']);
    await again.close();
    const all = async (d: string): Promise<string[]> =>
      (await readdir(d, { withFileTypes: true })).flatMap((e) => (e.isDirectory() ? [] : [e.name]));
    expect((await all(join(dir, 'events/2026'))).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('rejects paths that escape the root', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-state-'));
    await expect(createNodeFs(dir).read('../outside')).rejects.toThrow();
  });
});

describe('node filesystem adapter: exclusive create is the compare-and-swap primitive', () => {
  it('exactly one contender creates a path, with the full content visible at once', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-excl-'));
    const fs = createNodeFs(dir);
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, i) => fs.createExclusive('l/001.json', `c${i}`)),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await fs.read('l/001.json')).toMatch(/^c\d+$/);
    expect(await readdir(join(dir, 'l'))).toEqual(['001.json']); // no temp leftovers
  });

  it('the precommit check runs after preparation and aborts without leaving anything visible', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-pre-'));
    const order: string[] = [];
    const fs = createNodeFs(dir, { afterPrepare: async () => void order.push('prepared') });
    const deny = async () => {
      order.push('precommit');
      throw new Error('LOST');
    };
    await expect(fs.writeAtomic('a.json', 'x', deny)).rejects.toThrow('LOST');
    await expect(fs.createExclusive('b.json', 'x', deny)).rejects.toThrow('LOST');
    expect(order).toEqual(['prepared', 'precommit', 'prepared', 'precommit']);
    expect(await readdir(dir)).toEqual([]);
  });
});
