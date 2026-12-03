import { spawnSync } from 'node:child_process';

const STEPS: Array<[string, string[]]> = [
  ['format', ['format:check']],
  ['lint', ['lint']],
  ['typecheck', ['typecheck']],
  ['test', ['test']],
  ['lines', ['check:lines']],
  ['build', ['build']],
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
