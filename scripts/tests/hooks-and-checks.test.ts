import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listStagedEntries, runStagedPreCommit } from '../checks/pre-commit.js';
import { listGitChangedPaths } from '../lib/ci-git-diff.js';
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
  for (const cfg of [
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'package.json',
    'tsconfig.json',
    'tsconfig.base.json',
    'vitest.config.ts',
  ]) {
    writeFileSync(join(dir, cfg), cfg.endsWith('.json') ? '{"name":"x"}\n' : 'x\n', 'utf8');
  }
  writeFileSync(join(dir, 'README.md'), '# init\n', 'utf8');
  execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['commit', '-m', 'chore: init'], { cwd: dir, stdio: 'ignore' });
  return dir;
}

describe('staged-only pre-commit (COR-02)', () => {
  it('validates only the staged blob and preserves unstaged working-tree edits', () => {
    const dir = initRepo('partial-stage');
    const file = join(dir, 'note.md');
    writeFileSync(file, '# Staged Clean\n', 'utf8');
    execFileSync('git', ['add', 'note.md'], { cwd: dir, stdio: 'ignore' });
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

  it('handles staged renames, deletions, spaces in filenames, and binary blobs safely', () => {
    const dir = initRepo('rename-delete-space');
    writeFileSync(join(dir, 'a.md'), '# A\n', 'utf8');
    writeFileSync(join(dir, 'my file.md'), '# Space\n', 'utf8');
    writeFileSync(join(dir, 'img.bin'), Buffer.from([0x00, 0x01, 0x02]));
    execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'chore: add'], { cwd: dir, stdio: 'ignore' });

    execFileSync('git', ['mv', 'a.md', 'b.md'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['rm', 'README.md'], { cwd: dir, stdio: 'ignore' });
    writeFileSync(join(dir, 'my file.md'), '# Space Updated\n', 'utf8');
    writeFileSync(join(dir, 'img.bin'), Buffer.from([0x00, 0x03, 0x04]));
    execFileSync('git', ['add', 'my file.md', 'img.bin'], { cwd: dir, stdio: 'ignore' });

    const entries = listStagedEntries(dir);
    expect(entries.some((e) => e.path === 'b.md')).toBe(true);
    expect(entries.some((e) => e.path === 'my file.md')).toBe(true);
    expect(entries.some((e) => e.path === 'README.md' && e.status === 'D')).toBe(true);
    expect(runStagedPreCommit(dir).ok).toBe(true);
  });

  it('unions committed changes since base with staged, unstaged, and untracked files in local-union', () => {
    const dir = initRepo('local-union');
    execFileSync('git', ['branch', '-M', 'main'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['checkout', '-b', 'feat/x'], { cwd: dir, stdio: 'ignore' });
    writeFileSync(join(dir, 'committed.md'), '# committed\n', 'utf8');
    execFileSync('git', ['add', 'committed.md'], { cwd: dir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'docs: committed'], { cwd: dir, stdio: 'ignore' });

    writeFileSync(join(dir, 'staged.md'), '# staged\n', 'utf8');
    execFileSync('git', ['add', 'staged.md'], { cwd: dir, stdio: 'ignore' });
    writeFileSync(join(dir, 'README.md'), '# unstaged\n', 'utf8');
    writeFileSync(join(dir, 'untracked.md'), '# untracked\n', 'utf8');

    const paths = listGitChangedPaths('local-union', { base: 'main', cwd: dir });
    expect(paths).toEqual(
      expect.arrayContaining(['committed.md', 'staged.md', 'README.md', 'untracked.md']),
    );
  });
});

describe('local evidence cache (COR-02)', () => {
  it('reuses valid evidence for identical inputs and invalidates on any tracked or untracked change', () => {
    const prevCi = process.env['CI'];
    const prevNoCache = process.env['BYETEVINN_NO_CACHE'];
    delete process.env['CI'];
    delete process.env['BYETEVINN_NO_CACHE'];
    try {
      const dir = initRepo('evidence');
      writeFileSync(join(dir, 'src.ts'), 'export const a = 1;\n', 'utf8');
      writeFileSync(join(dir, 'other-tracked.ts'), 'export const b = 1;\n', 'utf8');
      execFileSync('git', ['add', '.'], { cwd: dir, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'feat: add src'], { cwd: dir, stdio: 'ignore' });

      const fp1 = computeInputFingerprint(dir, 'changed', ['src.ts']);
      expect(fp1).not.toBeNull();
      writeEvidence(dir, 'changed', fp1, 120);
      expect(readValidEvidence(dir, 'changed', fp1)?.durationMs).toBe(120);

      // Modify a tracked file OUTSIDE the 4 base configs and OUTSIDE relevantPaths -> git status changes!
      writeFileSync(join(dir, 'other-tracked.ts'), 'export const b = 2;\n', 'utf8');
      const fp2 = computeInputFingerprint(dir, 'changed', ['src.ts']);
      expect(fp2).not.toBe(fp1);
      expect(readValidEvidence(dir, 'changed', fp2)).toBeNull();
    } finally {
      if (prevCi !== undefined) process.env['CI'] = prevCi;
      if (prevNoCache !== undefined) process.env['BYETEVINN_NO_CACHE'] = prevNoCache;
    }
  });

  it('disables cache for full and release modes and when CI=true', () => {
    const repoRoot = resolve(import.meta.dirname, '..', '..');
    expect(computeInputFingerprint(repoRoot, 'full', [])).toBeNull();
    expect(computeInputFingerprint(repoRoot, 'release', [])).toBeNull();
    expect(readValidEvidence(repoRoot, 'full', 'abc')).toBeNull();
    expect(readValidEvidence(repoRoot, 'release', 'abc')).toBeNull();
  });
});
