import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listStagedEntries, runStagedPreCommit } from '../checks/pre-commit.js';
import {
  computeInputFingerprint,
  readValidEvidence,
  writeEvidence,
} from '../lib/local-evidence.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'byetevinn-hooks-'));
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }));

function initRepo(name: string): string {
  const dir = join(tmpRoot, name);
  mkdirSync(dir, { recursive: true });
  execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir, stdio: 'ignore' });
  writeFileSync(join(dir, 'README.md'), '# init\n', 'utf8');
  execFileSync('git', ['add', 'README.md'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('staged-only pre-commit', () => {
  it('validates only the staged blob and preserves unstaged working-tree edits', () => {
    const dir = initRepo('partial-stage');
    const file = join(dir, 'note.md');
    writeFileSync(file, '# Staged Clean\n', 'utf8');
    execFileSync('git', ['add', 'note.md'], { cwd: dir, stdio: 'ignore' });
    // Unstaged dirty edit (would fail secret scan if working tree were checked instead of staged blob)
    const token = ['ghp', 'A'.repeat(36)].join('_');
    writeFileSync(file, `# Unstaged Dirty ${token}\n`, 'utf8');

    const res = runStagedPreCommit(dir);
    expect(res.ok).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain(token);
  });

  it('rejects staged secret leaks and staged line-limit violations', () => {
    const dir = initRepo('rejections');
    const token = ['ghp', 'B'.repeat(36)].join('_');
    writeFileSync(join(dir, 'secret.txt'), `token=${token}\n`, 'utf8');
    writeFileSync(join(dir, 'big.ts'), `${'const x = 1;\n'.repeat(305)}`, 'utf8');
    execFileSync('git', ['add', 'secret.txt', 'big.ts'], { cwd: dir, stdio: 'ignore' });

    const res = runStagedPreCommit(dir);
    expect(res.ok).toBe(false);
    expect(res.errors.join('\n')).toMatch(/github-token/);
    expect(res.errors.join('\n')).toMatch(/limite 300/);
  });

  it('handles staged renames and deletions without failing', () => {
    const dir = initRepo('rename-delete');
    writeFileSync(join(dir, 'a.md'), '# A\n', 'utf8');
    execFileSync('git', ['add', 'a.md'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'chore: add a'], { cwd: dir, stdio: 'ignore' });

    execFileSync('git', ['mv', 'a.md', 'b.md'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['rm', 'README.md'], { cwd: dir, stdio: 'ignore' });
    const entries = listStagedEntries(dir);
    expect(entries.some((e) => e.path === 'b.md')).toBe(true);
    expect(entries.some((e) => e.path === 'README.md' && e.status === 'D')).toBe(true);
    expect(runStagedPreCommit(dir).ok).toBe(true);
  });
});

describe('local evidence cache', () => {
  it('reuses valid evidence for identical inputs and invalidates on file change', () => {
    const prev = process.env['CI'];
    delete process.env['CI'];
    try {
      const dir = join(tmpRoot, 'evidence');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lock1\n', 'utf8');
      writeFileSync(join(dir, 'package.json'), '{"name":"x"}\n', 'utf8');
      writeFileSync(join(dir, 'tsconfig.json'), '{}\n', 'utf8');
      writeFileSync(join(dir, 'tsconfig.base.json'), '{}\n', 'utf8');
      writeFileSync(join(dir, 'src.ts'), 'export const a = 1;\n', 'utf8');

      const fp1 = computeInputFingerprint(dir, 'changed', ['src.ts']);
      writeEvidence(dir, 'changed', fp1, 120);
      expect(readValidEvidence(dir, 'changed', fp1)?.durationMs).toBe(120);

      writeFileSync(join(dir, 'src.ts'), 'export const a = 2;\n', 'utf8');
      const fp2 = computeInputFingerprint(dir, 'changed', ['src.ts']);
      expect(fp2).not.toBe(fp1);
      expect(readValidEvidence(dir, 'changed', fp2)).toBeNull();
    } finally {
      if (prev !== undefined) process.env['CI'] = prev;
    }
  });

  it('never reuses local evidence when CI=true', () => {
    const prev = process.env['CI'];
    process.env['CI'] = 'true';
    try {
      const repoRoot = resolve(import.meta.dirname, '..', '..');
      const fp = computeInputFingerprint(repoRoot, 'full', []);
      expect(readValidEvidence(repoRoot, 'full', fp)).toBeNull();
    } finally {
      if (prev === undefined) delete process.env['CI'];
      else process.env['CI'] = prev;
    }
  });
});
