import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { limitFor } from '../../packages/core/src/line-limits.js';

/** Generated files and lockfiles are exempt (documented in AGENTS.md). */
const EXEMPT = [/pnpm-lock\.yaml$/, /\.generated\./];
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'coverage']);
const CODE = /\.(ts|tsx|js|mjs|cjs)$/;

export function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (CODE.test(name) && !EXEMPT.some((r) => r.test(full))) out.push(full);
  }
  return out;
}

export function findViolations(files: string[]): string[] {
  const bad: string[] = [];
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n').length;
    const limit = limitFor(file);
    if (lines > limit) bad.push(`${file}: ${lines} linhas (limite ${limit})`);
  }
  return bad;
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith('check-lines.ts')
) {
  const bad = findViolations(walk('.'));
  if (bad.length > 0) {
    console.error(bad.join('\n'));
    process.exit(1);
  }
  console.log('check:lines OK');
}
