import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { limitFor } from '../../packages/core/src/line-limits.js';
import { findContentLeaks } from './check-privacy.js';

const CODE_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
const EXEMPT_LINES = [/pnpm-lock\.yaml$/, /\.generated\./];
const PRETTIER_EXT = /\.(ts|tsx|js|mjs|cjs|json|md|yml|yaml|css|html)$/;
const ESLINT_EXT = /\.(ts|tsx|js|mjs|cjs)$/;
const MAX_TEXT_BYTES = 2_000_000;

export interface StagedEntry {
  status: string;
  path: string;
}

export function listStagedEntries(cwd = '.'): StagedEntry[] {
  const raw = execFileSync('git', ['diff', '--cached', '--name-status', '-z', '-M'], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
  });
  const tokens = raw.split('\0');
  const entries: StagedEntry[] = [];
  let i = 0;
  while (i < tokens.length) {
    const status = tokens[i++] ?? '';
    if (!status) continue;
    if (status[0] === 'R' || status[0] === 'C') {
      i++;
      const newPath = tokens[i++] ?? '';
      if (newPath) entries.push({ status: status[0], path: newPath });
    } else {
      const path = tokens[i++] ?? '';
      if (path) entries.push({ status: status[0]!, path });
    }
  }
  return entries;
}

function readStagedBlob(path: string, cwd: string): Buffer | null {
  try {
    return execFileSync('git', ['show', `:0:${path}`], {
      cwd,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

function repoBin(name: string): string {
  return resolve(import.meta.dirname, '../../node_modules/.bin', name);
}

export function runStagedPreCommit(cwd = '.'): { ok: boolean; errors: string[] } {
  const entries = listStagedEntries(cwd).filter((e) => e.status !== 'D');
  const errors: string[] = [];
  if (entries.length === 0) return { ok: true, errors };

  for (const { path } of entries) {
    const buf = readStagedBlob(path, cwd);
    if (!buf) {
      errors.push(`${path}: não foi possível ler blob staged (fail-closed)`);
      continue;
    }

    const isBinary = buf.includes(0);
    const isTooLarge = buf.byteLength > MAX_TEXT_BYTES;
    const text = isBinary || isTooLarge ? '' : buf.toString('utf8');

    errors.push(...findContentLeaks(path, text));
    if (isBinary || isTooLarge) continue;

    if (CODE_EXT.test(path) && !EXEMPT_LINES.some((r) => r.test(path))) {
      const lines = text.split('\n').length;
      const limit = limitFor(path);
      if (lines > limit) errors.push(`${path}: ${lines} linhas (limite ${limit})`);
    }

    if (PRETTIER_EXT.test(path)) {
      const pRes = spawnSync(repoBin('prettier'), ['--check', '--stdin-filepath', path], {
        input: text,
        encoding: 'utf8',
      });
      if (pRes.status !== 0) errors.push(`${path}: formatação Prettier inválida (staged)`);
    }

    if (ESLINT_EXT.test(path)) {
      const eRes = spawnSync(repoBin('eslint'), ['--stdin', '--stdin-filename', path], {
        input: text,
        encoding: 'utf8',
      });
      if (eRes.status !== 0) {
        const out = (eRes.stdout || eRes.stderr || '').trim();
        errors.push(`${path}: erro ESLint (staged)${out ? `\n${out}` : ''}`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

if (import.meta.url === `file://${resolve(process.argv[1] ?? '')}`) {
  const res = runStagedPreCommit('.');
  if (!res.ok) {
    console.error(res.errors.join('\n'));
    process.exit(1);
  }
  console.log('pre-commit (staged-only) OK');
}
