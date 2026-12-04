import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../apps/collector/src/cli/cli.js';
import { commit, detail, fakeGithub } from '../../apps/collector/tests/helpers/fake-github.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';

const KEY = 'k'.repeat(40);
const NOW = Date.parse('2026-03-10T15:00:00Z');
const root = mkdtempSync(join(tmpdir(), 'seal-e2e-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const git = (cwd: string, ...a: string[]): string =>
  execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function world() {
  return {
    calls: [] as string[],
    official: [{ date: '2026-03-02', contributionCount: 3 }],
    repos: [
      {
        id: 1,
        full: 'me/pub',
        languages: { TypeScript: 100 },
        commits: [commit('a1', { date: '2026-03-04T15:00:00Z' })],
        details: { a1: detail([['src/a.ts', 10, 1]]) },
      },
    ],
  };
}

function stateDir(): string {
  const dir = mkdtempSync(join(root, 'state-'));
  writeFileSync(
    join(dir, 'authorization.json'),
    JSON.stringify({
      login: 'me',
      authorized: true,
      collect: ['repo:1'],
      disclose: ['repo:1'],
      baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
    }),
  );
  return dir;
}

function publicRepo(): string {
  const bare = mkdtempSync(join(root, 'remote-'));
  git(bare, 'init', '--quiet', '--bare', '-b', 'generated');
  const work = mkdtempSync(join(root, 'work-'));
  git(work, 'init', '--quiet', '-b', 'generated');
  git(work, 'config', 'user.email', 't@example.invalid');
  git(work, 'config', 'user.name', 't');
  writeFileSync(join(work, 'README'), 'x');
  git(work, 'add', '.');
  git(work, 'commit', '--quiet', '-m', 'init');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '--quiet', 'origin', 'generated');
  return work;
}

const cli = (state: string, env: NodeJS.ProcessEnv, ...extra: string[]) => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return main(['sync', '--state-dir', state, '--bootstrap', ...extra], env, {
    transport: fakeGithub(world()),
    now: () => NOW,
  });
};

describe('F42: seal key from the CLI to the publisher', () => {
  it('real run is blocked without the key, and with a short key, without echoing it', async () => {
    const out: string[] = [];
    const s = stateDir();
    expect(await cli(s, { GITHUB_TOKEN: 't' })).toBe(3);
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    const short = 'secret-short';
    const code = await main(['sync', '--state-dir', s, '--bootstrap'], {
      GITHUB_TOKEN: 't',
      BYETEVINN_SEAL_KEY: short,
    });
    expect(code).toBe(3);
    expect(out.join('\n')).toContain('seal-key-invalid');
    expect(out.join('\n')).not.toContain(short);
    expect(existsSync(join(s, 'published/seal.json'))).toBe(false);
  });

  it('collect -> gate -> seal -> persistence -> publisher -> temporary Git', async () => {
    const s = stateDir();
    const env = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
    expect([0, 2]).toContain(await cli(s, env));
    const seal = readFileSync(join(s, 'published/seal.json'), 'utf8');
    expect(seal).not.toContain(KEY);

    const repo = publicRepo();
    const pub = { ...env, BYETEVINN_PUBLISH_ENABLED: '1' };
    const run = () => runPublish(parsePublishArgs(['run', '--state', s, '--repo', repo]), pub);
    expect(run()).toMatch(/published/);
    expect(existsSync(join(repo, 'data/manifest.json'))).toBe(true);
    expect(run()).toMatch(/unchanged/);
    // the wrong key can neither publish nor validate
    expect(() =>
      runPublish(parsePublishArgs(['validate', '--state', s]), {
        BYETEVINN_SEAL_KEY: 'z'.repeat(40),
      }),
    ).toThrow();
  });

  it('a key rotation on an unchanged snapshot re-seals it for the new key', async () => {
    const s = stateDir();
    await cli(s, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY });
    const NEW = 'n'.repeat(40);
    await cli(s, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: NEW });
    expect(
      runPublish(parsePublishArgs(['validate', '--state', s]), { BYETEVINN_SEAL_KEY: NEW }),
    ).toMatch(/bundle ok/);
    expect(() =>
      runPublish(parsePublishArgs(['validate', '--state', s]), { BYETEVINN_SEAL_KEY: KEY }),
    ).toThrow();
  });
});
