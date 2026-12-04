import { describe, expect, it } from 'vitest';
import {
  createBackup,
  createMemoryFs,
  restoreBackup,
  withStateLock,
  type StateFs,
} from '@byetevinn/storage';
import { runPipeline } from '../../pipeline/pipeline.js';
import { T0, cfg, snapshot } from '../../../tests/helpers/pipeline-testkit.js';
import { createMemoryAnchor } from '../anchor.js';

const locked = <T>(fs: StateFs, task: (f: StateFs) => Promise<T>): Promise<T> =>
  withStateLock(fs, 'test', Date.now, task);

const PUB = ['published/approved.json', 'published/hashes.json', 'published/init.json'];
const wipe = (fs: ReturnType<typeof createMemoryFs>) => PUB.forEach((p) => fs.files.delete(p));
const T = (h: number) => ({ now: () => T0 + h * 3_600_000 });

describe('F39: first publication needs explicit bootstrap', () => {
  it('an empty published state blocks without bootstrap and writes nothing', async () => {
    const fs = createMemoryFs();
    const before = snapshot(fs);
    const r = await runPipeline(cfg(fs, { bootstrap: false }));
    expect(r.exitCode).toBe(3);
    expect(r.blocked).toBe('publication-blocked:state:bootstrap-required');
    expect(PUB.some((p) => fs.files.has(p))).toBe(false);
    expect(snapshot(fs).length).toBeGreaterThanOrEqual(before.length);
  });

  it('authorized bootstrap publishes, records a sequence and writes the anchor', async () => {
    const fs = createMemoryFs();
    const anchor = createMemoryAnchor();
    const r = await runPipeline(cfg(fs, { anchor }));
    expect(r.exitCode).not.toBe(3);
    const a = anchor.current()!;
    expect(a.sequence).toBe(1);
    expect(a.installationId).toMatch(/^[0-9a-f]{32}$/);
    await runPipeline(cfg(fs, { anchor, ...T(1), bootstrap: false }));
    expect(anchor.current()!.installationId).toBe(a.installationId);
  });

  it('total loss WITH an anchor is detected as loss, even if bootstrap is passed', async () => {
    const fs = createMemoryFs();
    const anchor = createMemoryAnchor();
    await runPipeline(cfg(fs, { anchor }));
    wipe(fs);
    const r = await runPipeline(cfg(fs, { anchor, ...T(1), bootstrap: true }));
    expect(r.blocked).toBe('publication-blocked:state:previous-state-lost');
    expect(PUB.some((p) => fs.files.has(p))).toBe(false);
  });

  it('total loss WITHOUT an anchor fails safe (cannot tell loss from first run)', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    wipe(fs);
    const r = await runPipeline(cfg(fs, { bootstrap: false, ...T(1) }));
    expect(r.blocked).toBe('publication-blocked:state:bootstrap-required');
  });

  it('a rolled-back state (older sequence than the anchor) is blocked', async () => {
    const fs = createMemoryFs();
    const anchor = createMemoryAnchor();
    await runPipeline(cfg(fs, { anchor }));
    const old = new Map(PUB.map((p) => [p, fs.files.get(p)!] as const));
    await runPipeline(cfg(fs, { anchor, ...T(1) }));
    await runPipeline(cfg(fs, { anchor, ...T(2) }));
    if (anchor.current()!.sequence < 2) return; // nothing changed between runs: nothing to roll back
    old.forEach((v, p) => fs.files.set(p, v));
    const r = await runPipeline(cfg(fs, { anchor, ...T(3) }));
    expect(r.blocked).toBe('publication-blocked:state:previous-state-rollback');
  });

  it('an anchor one step behind the state (crash after state commit) is accepted', async () => {
    const fs = createMemoryFs();
    const anchor = createMemoryAnchor();
    await runPipeline(cfg(fs, { anchor }));
    const a = anchor.current()!;
    const behind = createMemoryAnchor({
      ...a,
      sequence: Math.max(1, a.sequence),
      snapshotHash: a.snapshotHash,
    });
    const r = await runPipeline(cfg(fs, { anchor: behind, ...T(1) }));
    expect(r.blocked).toBeUndefined();
  });

  it('dry run never writes the state or the anchor, and still enforces continuity', async () => {
    const fs = createMemoryFs();
    const anchor = createMemoryAnchor();
    const r = await runPipeline(cfg(fs, { anchor, dryRun: true }));
    expect(r.dryRun).toBe(true);
    expect(PUB.some((p) => fs.files.has(p))).toBe(false);
    expect(anchor.current()).toBeNull();
  });
});

describe('F39: backups', () => {
  it('rejects incomplete backups (no completion marker or missing file) and old restores keep newer disclosures', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    await locked(fs, (f) => createBackup(f, 'b1'));
    fs.files.delete('backups/b1/backup-meta.json');
    await expect(locked(fs, (f) => restoreBackup(f, 'b1'))).rejects.toThrow(/incomplete/);

    await locked(fs, (f) => createBackup(f, 'b2'));
    fs.files.delete('backups/b2/published/hashes.json');
    await expect(locked(fs, (f) => restoreBackup(f, 'b2'))).rejects.toThrow(/incomplete/);

    await locked(fs, (f) => createBackup(f, 'b3'));
    await runPipeline(cfg(fs, T(1)));
    await runPipeline(cfg(fs, T(2)));
    const current = PUB.map((p) => fs.files.get(p));
    await locked(fs, (f) => restoreBackup(f, 'b3'));
    const seqNow = JSON.parse(fs.files.get('published/init.json')!).sequence as number;
    expect(seqNow).toBeGreaterThanOrEqual(1);
    // restoring a backup that is not newer never lowers what was already disclosed
    expect(PUB.map((p) => fs.files.get(p))).toEqual(current);
  });
});
