/* Publication-stage benchmark (synthetic data, temporary local Git). Usage: pnpm exec tsx scripts/bench/publication.ts [samples] */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset } from '@byetevinn/privacy';
import { buildPublicBundle } from '../../apps/collector/src/publication/bundle/build.js';
import { publishBundle } from '../../apps/collector/src/publication/bundle/git-publish.js';
import { reuseFromRemote } from '../../apps/collector/src/publication/bundle/reuse.js';

const samples = Number(process.argv[2] ?? 5);
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const time = <T>(fn: () => T): [T, number] => {
  const t = performance.now();
  const r = fn();
  return [r, performance.now() - t];
};
const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const approve = (d: unknown) =>
  publishDataset(d, { authorized: true }, { previous: 'first-publication' });
const git = (cwd: string, ...a: string[]) =>
  execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const root = mkdtempSync(join(tmpdir(), 'bench-pub-'));
const rows: Record<string, number[]> = {};
const add = (k: string, ms: number): void => void (rows[k] ??= []).push(ms);
let sizeKb = 0;
let svgCount = 0;

for (let i = 0; i < samples; i++) {
  const a = approve(real());
  const [full, tFull] = time(() =>
    buildPublicBundle({ approved: a, nowIso: '2026-03-10T15:00:00Z' }),
  );
  add('bundle completo (24 SVGs)', tFull);
  sizeKb = [...full.files.values()].reduce((n, c) => n + Buffer.byteLength(c), 0) / 1024;
  svgCount = [...full.files.keys()].filter((p) => p.endsWith('.svg')).length;
  const d2 = real();
  d2.sync = {
    ...d2.sync,
    lastAttemptAt: '2026-02-05T11:59:00Z',
    lastFullSyncAt: '2026-02-05T11:59:00Z',
  };
  const b = approve(d2);
  const [inc, tInc] = time(() =>
    buildPublicBundle({
      approved: b,
      nowIso: '2026-03-10T15:00:00Z',
      reuse: reuseFromRemote(full.files)!,
    }),
  );
  add('bundle status-only (render seletivo)', tInc);
  const [noop, tNoop] = time(() =>
    buildPublicBundle({
      approved: a,
      nowIso: '2026-03-10T15:00:00Z',
      reuse: reuseFromRemote(full.files)!,
    }),
  );
  add('bundle sem mudança (reuso total)', tNoop);
  if (i === 0)
    console.log(
      `render status-only: ${JSON.stringify(inc.render)}; sem mudança: ${JSON.stringify(noop.render)}`,
    );

  const bare = mkdtempSync(join(root, 'r-'));
  git(bare, 'init', '--quiet', '--bare', '-b', 'generated');
  const work = mkdtempSync(join(root, 'w-'));
  git(work, 'init', '--quiet', '-b', 'generated');
  git(work, 'config', 'user.email', 'b@example.invalid');
  git(work, 'config', 'user.name', 'b');
  writeFileSync(join(work, 'README'), 'x');
  git(work, 'add', '.');
  git(work, 'commit', '--quiet', '-m', 'i');
  git(work, 'remote', 'add', 'origin', bare);
  git(work, 'push', '--quiet', 'origin', 'generated');
  const opts = (files: Map<string, string>) => ({
    repoDir: work,
    branch: 'generated',
    files,
    message: 'chore(data): bench',
    identity: { name: 'b', email: 'b@example.invalid' },
  });
  add('git: primeira publicação (27 arquivos)', time(() => publishBundle(opts(full.files)))[1]);
  add('git: status-only (poucos arquivos)', time(() => publishBundle(opts(inc.files)))[1]);
  add('git: no-op (sem commit)', time(() => publishBundle(opts(inc.files)))[1]);
  void readdirSync;
  void statSync;
}
rmSync(root, { recursive: true, force: true });
console.log(`| Etapa | mediana de ${samples} (ms) |\n| --- | ---: |`);
for (const [k, v] of Object.entries(rows)) console.log(`| ${k} | ${median(v).toFixed(1)} |`);
console.log(`Bundle: ${svgCount} SVGs, ${sizeKb.toFixed(0)} KB no total.`);
