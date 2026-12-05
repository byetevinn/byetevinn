import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bootstrapGeneratedBranch } from '../ops/bootstrap-generated.js';

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

describe('bootstrapGeneratedBranch', () => {
  it('fails closed without authorization, bootstraps orphan generated branch on cold start, and is idempotent', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-boot-gen-test-'));
    try {
      const bare = join(dir, 'remote.git');
      git(dir, ['init', '--quiet', '--bare', '-b', 'main', bare]);

      expect(() => bootstrapGeneratedBranch({ remoteUrl: bare, authorized: false })).toThrow(
        /explicit authorization/,
      );

      const first = bootstrapGeneratedBranch({ remoteUrl: bare, authorized: true });
      expect(first.status).toBe('bootstrapped');

      const files = git(bare, ['ls-tree', '-r', '--name-only', 'refs/heads/generated']).split('\n');
      expect(files.sort()).toEqual(['data/manifest.json', 'data/status.json']);

      const status = JSON.parse(git(bare, ['show', 'refs/heads/generated:data/status.json']));
      expect(status.invalidated).toBe(true);
      expect(status.status).toBe('never');

      // Re-run is idempotent and preserves the existing commit
      const second = bootstrapGeneratedBranch({ remoteUrl: bare, authorized: true });
      expect(second).toEqual({ status: 'already-exists' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
