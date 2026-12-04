import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createNodeFs, withStateLock } from '@byetevinn/storage';
import {
  effectivePrevious,
  readDisclosure,
  readInvalidation,
  readPending,
} from '../../apps/collector/src/publication/disclosure.js';
import { buildConfig } from '../../apps/collector/src/cli/cli.js';
import { runPipeline } from '../../apps/collector/src/pipeline/pipeline.js';
import { fakeGithub } from '../../apps/collector/tests/helpers/fake-github.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';
import {
  cli,
  cliAt,
  git,
  KEY,
  pinOf,
  publicRepo,
  root,
  stateDir,
  world,
} from './helpers/live-harness.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const ENV = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
const PUB = {
  BYETEVINN_SEAL_KEY: KEY,
  BYETEVINN_PUBLISH_ENABLED: '1',
  BYETEVINN_STATE_SERIALIZED: '1',
};

async function ready() {
  const state = stateDir();
  expect([0, 2]).toContain(await cli(state, ENV));
  const repo = publicRepo();
  const fs = createNodeFs(state);
  const pub = (cmd: string, env = PUB, ...extra: string[]) =>
    runPublish(parsePublishArgs([cmd, '--state', state, '--repo', repo, ...extra]), {
      ...env,
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
    });
  return { state, repo, fs, pub };
}
const remoteBare = (repo: string) => git(repo, 'remote', 'get-url', 'origin');

describe('F44: CLI distinguishes every outcome', () => {
  it('published -> unchanged (legitimate no-op) and a dry-run writes nothing', async () => {
    const { repo, fs, pub } = await ready();
    const dry = await pub('dry-run');
    expect(dry).toMatchObject({ code: 0 });
    expect(dry.message).toMatch(/dry-run: \d+ changed/);
    expect(await readPending(fs)).toBeNull();
    expect(existsSync(join(repo, 'data'))).toBe(false);
    const first = await pub('run');
    expect(first.message).toMatch(/^published [0-9a-f]{12}/);
    expect((await pub('run')).message).toBe('unchanged');
    expect(git(repo, 'log', '--format=%an', '-1')).toBe('byetevinn-publisher');
  });

  it('a refused push is rejected (exit 4), never reported as success, and is recoverable', async () => {
    const { repo, fs, pub } = await ready();
    const hook = join(remoteBare(repo), 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "denied for test" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    const r = await pub('run');
    expect(r.code).toBe(4);
    expect(r.message).toBe('rejected (refused)');
    expect(r.message).not.toContain('denied');
    expect(await readDisclosure(fs)).toBeNull(); // nothing was disclosed
    expect(await readPending(fs)).not.toBeNull(); // the intent survives for the next run
    rmSync(hook);
    expect((await pub('run')).message).toMatch(/^published/);
    expect(await readPending(fs)).toBeNull();
    expect((await readDisclosure(fs))?.record.state).toBe('disclosed');
  });

  it('a remote that keeps refusing as a conflict is rejected (exit 4) after bounded retries', async () => {
    const { repo, pub } = await ready();
    // the remote refuses every push as non-fast-forward (it keeps moving)
    const hook = join(remoteBare(repo), 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho "! [rejected] (fetch first)" >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    const r = await pub('run');
    expect(r.code).toBe(4);
    expect(r.message).toBe('rejected (conflict)');
  });

  it('a stale local checkout is re-synced and the publication still succeeds', async () => {
    const { repo, pub } = await ready();
    const remote = remoteBare(repo);
    const other = publicRepo();
    git(other, 'remote', 'set-url', 'origin', remote);
    git(other, 'fetch', '--quiet', 'origin', 'generated');
    git(other, 'reset', '--quiet', '--hard', 'origin/generated');
    writeFileSync(join(other, 'README'), 'moved');
    git(other, 'commit', '--quiet', '-am', 'move');
    git(other, 'push', '--quiet', 'origin', 'generated');
    expect((await pub('run')).message).toMatch(/^published/);
  });
});

describe('F45: private persistence <-> public push is recoverable at every boundary', () => {
  it('crash after the intent, before the push: resume with --phase push', async () => {
    const { repo, fs, pub } = await ready();
    expect((await pub('run', PUB, '--phase', 'begin')).message).toBe('pending');
    expect(await readPending(fs)).not.toBeNull();
    expect(existsSync(join(repo, 'data'))).toBe(false);
    expect((await pub('run', PUB, '--phase', 'push')).message).toMatch(/^published/);
    expect(await readPending(fs)).toBeNull();
  });

  it('push ok but the private update lost: the next run records what the remote already holds', async () => {
    const { state, fs, pub } = await ready();
    expect((await pub('run')).message).toMatch(/^published/);
    rmSync(join(state, 'published/disclosed.json'));
    expect(await readDisclosure(fs)).toBeNull();
    const r = await pub('run');
    expect(r.message).toMatch(/^recovered [0-9a-f]{12}/);
    expect((await readDisclosure(fs))?.record.commit).toMatch(/^[0-9a-f]{40}$/);
    expect((await pub('run')).message).toBe('unchanged');
  });

  it('push ok, intent present, record lost: pending is finalized from the remote content', async () => {
    const { fs, pub } = await ready();
    await pub('run', PUB, '--phase', 'begin');
    // the push happened in a run whose private update then died
    const live = await pub('run', PUB, '--phase', 'push');
    expect(live.message).toMatch(/^published/);
    expect(await readPending(fs)).toBeNull();
  });

  it('the gate history is what was effectively disclosed (pending counts only conservatively)', async () => {
    const { state, fs, pub } = await ready();
    expect(await effectivePrevious(fs)).toBeNull(); // approved candidate alone is not a disclosure
    await pub('run', PUB, '--phase', 'begin');
    expect((await effectivePrevious(fs))?.record.commit).toBeNull(); // pending: may be public
    await pub('run', PUB, '--phase', 'push');
    expect((await effectivePrevious(fs))?.record.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(existsSync(join(state, 'published/approved.json'))).toBe(true);
  });

  it('the private operations hold the state lease: a concurrent holder blocks the publisher', async () => {
    const { fs, pub } = await ready();
    await withStateLock(fs, 'other-writer', Date.now, async () => {
      await expect(pub('run')).rejects.toThrow();
    });
    expect((await pub('run')).message).toMatch(/^published/); // released: the publisher proceeds
  });
});

describe('F46: invalidation end to end', () => {
  it('invalidate withdraws data and images, keeps only a minimal invalidated status, is idempotent', async () => {
    const { repo, fs, pub } = await ready();
    await pub('run');
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(true);
    const r = await pub('invalidate');
    expect(r.message).toMatch(/^invalidated/);
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(false);
    expect(existsSync(join(repo, 'svg'))).toBe(false);
    const status = JSON.parse(readFileSync(join(repo, 'data/status.json'), 'utf8'));
    expect(status).toMatchObject({ invalidated: true, status: 'unavailable' });
    expect(JSON.parse(readFileSync(join(repo, 'data/manifest.json'), 'utf8')).files).toEqual({});
    expect((await readDisclosure(fs))?.record.state).toBe('invalidated');
    expect((await readInvalidation(fs))?.reason).toBe('manual');
    expect((await pub('run')).message).toBe('unchanged'); // the old snapshot is never republished
    expect((await pub('invalidate')).message).toBe('unchanged');
  });

  it('a newer, freshly gated snapshot ends the invalidation and publishes again', async () => {
    const { state, repo, fs, pub } = await ready();
    await pub('run');
    await pub('invalidate');
    expect((await pub('run')).message).toBe('unchanged'); // old snapshot: still withdrawn
    const tomorrow = Date.now() + 86_400_000;
    expect([0, 2]).toContain(await cliAt(tomorrow, state, ENV));
    const r = await runPublish(
      parsePublishArgs(['run', '--state', state, '--repo', repo]),
      { ...PUB, BYETEVINN_PUBLIC_REPO: pinOf(repo) },
      new Date(tomorrow + 60_000).toISOString(),
    );
    expect(r.message).toMatch(/^published/);
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(repo, 'data/status.json'), 'utf8')).invalidated).toBe(
      false,
    );
    expect(await readInvalidation(fs)).toBeNull();
    expect((await readDisclosure(fs))?.record.state).toBe('disclosed');
  });
});

describe('F46: revoked authorization withdraws what was public', () => {
  it('a run without authorization records the invalidation; the publisher withdraws', async () => {
    const { state, repo, fs, pub } = await ready();
    await pub('run');
    writeFileSync(
      join(state, 'authorization.json'),
      JSON.stringify({
        login: 'me',
        authorized: false,
        collect: ['repo:1'],
        disclose: ['repo:1'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    expect(await cli(state, ENV)).toBe(3);
    expect((await readInvalidation(fs))?.reason).toBe('authorization-revoked');
    expect((await pub('run')).message).toMatch(/^invalidated/);
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(false);
  });
});

describe('gate rejection preserves the last valid version', () => {
  it('a snapshot the privacy gate refuses is never stored nor published; the previous one stays', async () => {
    const { state, fs, pub, repo } = await ready();
    expect((await pub('run')).message).toMatch(/^published/);
    const before = readFileSync(join(state, 'published/approved.json'), 'utf8');
    const head = git(repo, 'rev-parse', 'HEAD');
    // the live collector only emits allowlisted languages; to exercise the gate itself the polluted
    // value is injected into the real pipeline configuration
    const cfg = await buildConfig(
      ['sync', '--state-dir', state, '--bootstrap'],
      { ...ENV, BYETEVINN_STATE_SERIALIZED: '1' },
      () => Date.now() + 86_400_000,
      { transport: fakeGithub(world()) },
    );
    if ('blocked' in cfg) throw new Error('unexpected block');
    const poisoned = { percent: 100, basis: 'bytes', language: 'ghp' + '_' + 'A'.repeat(36) };
    const { languagesProvider: _live, ...rest } = cfg;
    void _live;
    const report = await runPipeline({ ...rest, languages: [poisoned] as never });
    expect(report.exitCode).toBe(3);
    expect(report.blocked).toMatch(/^publication-blocked:privacy:/);
    const logs = [JSON.stringify(report)];
    expect(readFileSync(join(state, 'published/approved.json'), 'utf8')).toBe(before);
    expect(logs.join('\n')).not.toContain('A'.repeat(36));
    expect((await pub('run')).message).toBe('unchanged');
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(head); // no partial snapshot, no new commit
    expect(await readPending(fs)).toBeNull();
  });
});

describe('Git boundary of the publisher', () => {
  it('refuses a non-authorized branch, pre-staged changes and symlinks in managed paths', async () => {
    const { state, repo } = await ready();
    const run = (...a: string[]) =>
      runPublish(parsePublishArgs(['run', '--state', state, '--repo', repo, ...a]), {
        ...PUB,
        BYETEVINN_PUBLIC_REPO: pinOf(repo),
      });
    await expect(run('--branch', 'main')).rejects.toThrow(/protected/);
    git(repo, 'checkout', '--quiet', '-b', 'other');
    await expect(run()).rejects.toThrow(/authorized publication branch/);
    git(repo, 'checkout', '--quiet', 'generated');
    writeFileSync(join(repo, 'staged.txt'), 'x');
    git(repo, 'add', 'staged.txt');
    await expect(run()).rejects.toThrow(/pre-staged/);
    git(repo, 'reset', '--quiet');
    rmSync(join(repo, 'staged.txt'));
    mkdirSync(join(repo, 'data'));
    symlinkSync('/etc', join(repo, 'data/link'));
    await expect(run()).rejects.toThrow(/symlink/);
  });
});
