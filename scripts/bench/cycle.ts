/* Simulated complete cycle: CLI sync (simulated API) -> gate -> seal -> publisher -> temporary Git. Usage: tsx scripts/bench/cycle.ts [samples] */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../apps/collector/src/cli/cli.js';
import { commit, detail, fakeGithub } from '../../apps/collector/tests/helpers/fake-github.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';

const KEY = 'k'.repeat(40);
const samples = Number(process.argv[2] ?? 5);
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const world = (n: number) => ({
  calls: [] as string[],
  repos: [
    {
      id: 1,
      full: 'me/pub',
      languages: { TypeScript: 100 },
      commits: Array.from({ length: n }, (_, i) =>
        commit(`c${i}`, { date: `2026-03-${String(1 + (i % 9)).padStart(2, '0')}T15:00:00Z` }),
      ),
      details: Object.fromEntries(
        Array.from({ length: n }, (_, i) => [`c${i}`, detail([['a.ts', 3, 1]])]),
      ),
    },
  ],
});
const log = console.log;
console.log = () => undefined;
const t: Record<string, number[]> = {
  'sync completo (200 commits, API simulada)': [],
  'sync repetido, mesma janela (sobreposição de 24 h)': [],
  'publicação completa': [],
  'publicação no-op': [],
};
let requests = 0;
for (let i = 0; i < samples; i++) {
  const root = mkdtempSync(join(tmpdir(), 'bench-cycle-'));
  const state = join(root, 'state');
  writeFileSync(join(root, 'a.json'), '');
  execFileSync('mkdir', ['-p', state]);
  writeFileSync(
    join(state, 'authorization.json'),
    JSON.stringify({
      login: 'me',
      authorized: true,
      collect: ['repo:1'],
      disclose: ['repo:1'],
      baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
    }),
  );
  const bare = join(root, 'me', 'pub.git');
  execFileSync('git', ['init', '--quiet', '--bare', '-b', 'generated', bare]);
  const work = join(root, 'work');
  execFileSync('git', ['init', '--quiet', '-b', 'generated', work]);
  git(work, 'config', 'user.email', 'b@example.invalid');
  git(work, 'config', 'user.name', 'b');
  writeFileSync(join(work, 'README'), 'x');
  git(work, 'add', '.');
  git(work, 'commit', '--quiet', '-m', 'i');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '--quiet', 'origin', 'generated');
  const env = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY, BYETEVINN_STATE_SERIALIZED: '1' };
  const w = world(200);
  const now = Date.parse('2026-03-10T15:00:00Z');
  let s = performance.now();
  await main(['sync', '--state-dir', state, '--bootstrap'], env, {
    transport: fakeGithub(w),
    now: () => now,
  });
  t['sync completo (200 commits, API simulada)']!.push(performance.now() - s);
  requests = w.calls.length;
  const pub = {
    BYETEVINN_SEAL_KEY: KEY,
    BYETEVINN_PUBLISH_ENABLED: '1',
    BYETEVINN_STATE_SERIALIZED: '1',
    BYETEVINN_PUBLIC_REPO: 'me/pub',
  };
  const run = () => runPublish(parsePublishArgs(['run', '--state', state, '--repo', work]), pub);
  s = performance.now();
  await run();
  t['publicação completa']!.push(performance.now() - s);
  s = performance.now();
  await run();
  t['publicação no-op']!.push(performance.now() - s);
  const w2 = world(200);
  s = performance.now();
  await main(['sync', '--state-dir', state], env, {
    transport: fakeGithub(w2),
    now: () => now + 300_000,
  });
  t['sync repetido, mesma janela (sobreposição de 24 h)']!.push(performance.now() - s);
  rmSync(root, { recursive: true, force: true });
}
console.log = log;
console.log(`| Etapa | mediana de ${samples} (ms) |\n| --- | ---: |`);
for (const [k, v] of Object.entries(t)) console.log(`| ${k} | ${median(v).toFixed(0)} |`);
console.log(`Requisições simuladas no sync completo: ${requests}`);
