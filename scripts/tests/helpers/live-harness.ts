import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi } from 'vitest';
import { main } from '../../../apps/collector/src/cli/cli.js';
import { commit, detail, fakeGithub } from '../../../apps/collector/tests/helpers/fake-github.js';

export const KEY = 'k'.repeat(40);
export const NOW = Date.parse('2026-03-10T15:00:00Z');
export const root = mkdtempSync(join(tmpdir(), 'pub-harness-'));

export const git = (cwd: string, ...a: string[]): string =>
  execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function world() {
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

export function stateDir(): string {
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

export function publicRepo(): string {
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

export const cli = (state: string, env: NodeJS.ProcessEnv, ...extra: string[]) =>
  cliAt(NOW, state, env, ...extra);

export const cliAt = (now: number, state: string, env: NodeJS.ProcessEnv, ...extra: string[]) =>
  cliWorld(world(), now, state, env, ...extra);

export const cliWorld = (
  w: ReturnType<typeof world>,
  now: number,
  state: string,
  env: NodeJS.ProcessEnv,
  ...extra: string[]
) => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  return main(
    ['sync', '--state-dir', state, '--bootstrap', ...extra],
    { BYETEVINN_STATE_SERIALIZED: '1', ...env },
    {
      transport: fakeGithub(w),
      now: () => now,
    },
  );
};

/** Pin (`owner/name`) of a working copy's origin, as the real workflow derives it from `github.repository`. */
export const pinOf = (repo: string): string =>
  git(repo, 'remote', 'get-url', 'origin')
    .split('/')
    .slice(-2)
    .join('/')
    .replace(/\.git$/, '');
