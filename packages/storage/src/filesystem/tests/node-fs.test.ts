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

describe('node filesystem adapter: compare-and-swap', () => {
  it('replaces only the exact observed content and puts back what was not its to replace', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-swap-'));
    const fs = createNodeFs(dir);
    expect(await fs.swap('l.json', null, 'one')).toBe(true);
    expect(await fs.swap('l.json', null, 'two')).toBe(false);
    expect(await fs.swap('l.json', 'stale', 'two')).toBe(false);
    expect(await fs.read('l.json')).toBe('one'); // restored after the failed attempt
    expect(await fs.swap('l.json', 'one', 'two')).toBe(true);
    expect(await fs.read('l.json')).toBe('two');
    expect(await fs.swap('absent.json', 'x', 'y')).toBe(false);
    expect(await readdir(dir)).toEqual(['l.json']);
  });
});
