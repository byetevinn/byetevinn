import { spawnSync } from 'node:child_process';

/** Order matters: build before typecheck (workspace types resolve to dist). */
const STEPS: Array<[string, string[]]> = [
  ['format', ['format:check']],
  ['lint', ['lint']],
  ['build', ['build']],
  ['verify-build', ['verify:build']],
  ['typecheck', ['typecheck']],
  ['test', ['test']],
  ['lines', ['check:lines']],
  ['duplication', ['check:duplication']],
  ['contracts', ['check:contracts']],
  ['privacy', ['check:privacy']],
  ['links', ['check:links']],
  ['workflows', ['check:workflows']],
  ['version', ['check:version']],
  ['roadmap', ['roadmap:validate']],
];

for (const [name, args] of STEPS) {
  console.log(`\n==> ${name}`);
  const res = spawnSync('pnpm', args, { stdio: 'inherit', shell: process.platform === 'win32' });
  if (res.status !== 0) {
    console.error(`\ncheck falhou na etapa: ${name}`);
    process.exit(res.status ?? 1);
  }
}
console.log('\npnpm check OK');
