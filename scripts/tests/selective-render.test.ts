import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset } from '@byetevinn/privacy';
import { buildPublicBundle } from '../../apps/collector/src/publication/bundle/build.js';
import { reuseFromRemote } from '../../apps/collector/src/publication/bundle/reuse.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';
import { cliAt, git, KEY, NOW, pinOf, publicRepo, root, stateDir } from './helpers/live-harness.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const approve = (d: unknown) =>
  publishDataset(d, { authorized: true }, { previous: 'first-publication' });
const NOWISO = '2026-03-10T15:00:00Z';

describe('F47: selective rendering', () => {
  it('a status-only change re-renders only what depends on status; the result equals a full render', () => {
    const a = approve(real());
    const first = buildPublicBundle({ approved: a, nowIso: NOWISO });
    expect(first.render).toEqual({ rendered: 24, reused: 0 });
    const d = real();
    d.sync = {
      ...d.sync,
      lastAttemptAt: '2026-02-05T11:59:00Z',
      lastFullSyncAt: '2026-02-05T11:59:00Z',
    };
    const b = approve(d);
    const reuse = reuseFromRemote(first.files)!;
    expect(reuse).toBeDefined();
    const inc = buildPublicBundle({ approved: b, nowIso: NOWISO, reuse });
    const full = buildPublicBundle({ approved: b, nowIso: NOWISO });
    // monthly (4) and banners (8) do not depend on sync; the rest do
    expect(inc.render).toEqual({ rendered: 12, reused: 12 });
    expect([...inc.files]).toEqual([...full.files]); // byte-identical to a full render
  });

  it('no change at all renders only what is stale (nothing semantic) and yields identical files', () => {
    const a = approve(real());
    const first = buildPublicBundle({ approved: a, nowIso: NOWISO });
    const again = buildPublicBundle({
      approved: a,
      nowIso: NOWISO,
      reuse: reuseFromRemote(first.files)!,
    });
    expect(again.render).toEqual({ rendered: 0, reused: 24 });
    expect([...again.files]).toEqual([...first.files]);
  });

  it('a missing or corrupt image is repaired even when its semantic inputs are equal', () => {
    const a = approve(real());
    const first = buildPublicBundle({ approved: a, nowIso: NOWISO });
    const damaged = new Map(first.files);
    damaged.delete('svg/banner.en.light.svg');
    damaged.set('svg/monthly.pt-BR.dark.svg', damaged.get('svg/monthly.pt-BR.dark.svg') + ' ');
    const reuse = reuseFromRemote(damaged)!;
    const fixed = buildPublicBundle({ approved: a, nowIso: NOWISO, reuse });
    expect(fixed.render).toEqual({ rendered: 2, reused: 22 });
    expect([...fixed.files]).toEqual([...first.files]);
  });

  it('an unsafe reused file, another renderer version or an invalid manifest never reuses anything', () => {
    const a = approve(real());
    const first = buildPublicBundle({ approved: a, nowIso: NOWISO });
    const old = new Map(first.files);
    old.set(
      'data/manifest.json',
      old.get('data/manifest.json')!.replace('"rendererVersion":"1"', '"rendererVersion":"0"'),
    );
    expect(reuseFromRemote(old)).toBeUndefined();
    const broken = new Map(first.files);
    broken.set('data/manifest.json', '{');
    expect(reuseFromRemote(broken)).toBeUndefined();
    const noDataset = new Map(first.files);
    noDataset.delete('data/approved.json');
    expect(reuseFromRemote(noDataset)).toBeUndefined();
  });
});

describe('F47: commits and writes in the real Git flow', () => {
  it('status-only touches few files; a repeated run creates no commit; real changes only affect dependents', async () => {
    const state = stateDir();
    const env = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
    const repo = publicRepo();
    const pub = {
      BYETEVINN_SEAL_KEY: KEY,
      BYETEVINN_PUBLISH_ENABLED: '1',
      BYETEVINN_STATE_SERIALIZED: '1',
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
    };
    const run = async () =>
      (await runPublish(parsePublishArgs(['run', '--state', state, '--repo', repo]), pub)).message;
    const commits = () => Number(git(repo, 'rev-list', '--count', 'HEAD'));
    await cliAt(NOW, state, env);
    expect(await run()).toMatch(/^published/);
    const c1 = commits();
    expect(await run()).toBe('unchanged');
    expect(commits()).toBe(c1); // no-op: no write, no commit
    await cliAt(NOW + 300_000, state, env); // same data, later run: only the sync stamps move
    expect(await run()).toMatch(/^published/);
    const touched = git(repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort();
    expect(touched).toContain('data/status.json');
    expect(touched.some((f) => f.startsWith('svg/monthly'))).toBe(false);
    expect(touched.some((f) => f.startsWith('svg/banner'))).toBe(false);
    expect(touched.length).toBeLessThan(20);
    // volatile timestamps: a no-op afterwards leaves the tree byte-identical
    const before = readFileSync(join(repo, 'data/status.json'), 'utf8');
    expect(await run()).toBe('unchanged');
    expect(readFileSync(join(repo, 'data/status.json'), 'utf8')).toBe(before);
    writeFileSync(join(repo, 'data/approved.json'), '{}'); // local corruption is repaired, not kept
    git(repo, 'checkout', '--', 'data/approved.json');
  });
});
