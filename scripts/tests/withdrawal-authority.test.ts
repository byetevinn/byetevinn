import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStateFs } from '@byetevinn/storage';
import { runPublisher } from '../../apps/collector/src/publication/publisher.js';
import { inspectPublicationState } from '../ops/pending-publish.js';
import { writeWriterAuthority } from '../ops/writer-authority.js';

const T0 = '2026-12-09T20:00:00Z';
const T1 = '2026-12-09T20:01:00Z';
function git(dir: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
function init(dir: string, name: string, branch: string, data = false) {
  const remote = join(dir, name + '.git');
  const local = join(dir, name);
  git(dir, 'init', '--bare', '-b', branch, remote);
  git(dir, 'clone', remote, local);
  git(local, 'config', 'user.name', 'fixture');
  git(local, 'config', 'user.email', 'fixture@example.com');
  writeFileSync(join(local, 'README.md'), 'synthetic test only\\n');
  if (data) {
    mkdirSync(join(local, 'data'));
    writeFileSync(join(local, 'data/fixture.json'), '{}\\n');
  }
  git(local, 'add', '.');
  git(local, 'commit', '-m', 'fixture');
  git(local, 'push', 'origin', branch);
  return { remote, local };
}
function persist(dir: string) {
  git(dir, 'add', 'state.sqlite', 'ops/writer-authority.json');
  git(dir, 'commit', '-m', 'persist fixture state');
  git(dir, 'push', 'origin', 'main');
}

describe('withdrawal authority on real SQLite and real publisher', () => {
  it.each([true, false])(
    'confirms withdrawal without inventing a disclosure (remote has data: %s)',
    async (hasData) => {
      const dir = mkdtempSync(join(tmpdir(), 'withdrawal-authority-'));
      try {
        const state = init(dir, 'private', 'main');
        const pub = init(dir, 'public', 'generated', hasData);
        await writeWriterAuthority(state.local, 'wsl', 'fixture', T0);
        const fs = openStateFs(state.local, { BYETEVINN_STATE_BACKEND: 'sqlite' });
        const opts = { fs, repoDir: pub.local, branch: 'generated', dryRun: false as const };
        const before = git(pub.local, 'rev-parse', 'HEAD');
        const begun = await runPublisher({
          ...opts,
          invalidateReason: 'manual',
          nowIso: T0,
          phase: 'begin',
        });
        expect(begun.status).toBe(hasData ? 'pending' : 'unchanged');
        expect(git(pub.local, 'rev-parse', 'HEAD')).toBe(before);
        await fs.close?.();
        persist(state.local);
        const other = join(dir, 'other');
        git(dir, 'clone', state.remote, other);
        if (hasData) {
          expect((await inspectPublicationState(other)).invalidationPending).toBe(true);
          await expect(writeWriterAuthority(other, 'actions', 'fixture', T0)).rejects.toThrow(
            /publication-in-flight/,
          );
          const next = openStateFs(state.local, { BYETEVINN_STATE_BACKEND: 'sqlite' });
          expect(
            (await runPublisher({ ...opts, fs: next, nowIso: T1, phase: 'push' })).status,
          ).toBe('invalidated');
          expect(await next.read('published/disclosed.json')).toBeNull();
          expect(await next.read('published/invalidation.json')).not.toBeNull();
          expect(await next.read('published/withdrawal-confirmed.json')).not.toBeNull();
          await next.close?.();
          persist(state.local);
          git(other, 'pull', '--ff-only', 'origin', 'main');
          expect(git(pub.local, 'ls-tree', '-r', '--name-only', 'HEAD', 'data')).not.toContain(
            'fixture.json',
          );
        }
        const restored = openStateFs(other, { BYETEVINN_STATE_BACKEND: 'sqlite' });
        const history = JSON.parse((await restored.read('published/disclosure-history.json'))!);
        expect(history.complete).toBe(false);
        await restored.close?.();
        expect(await inspectPublicationState(other)).toEqual({
          pending: false,
          invalidationPending: false,
          contentChanged: false,
          needsPublish: false,
        });
        expect((await writeWriterAuthority(other, 'actions', 'fixture', T1)).activeWriter).toBe(
          'actions',
        );
        const renewed = openStateFs(other, { BYETEVINN_STATE_BACKEND: 'sqlite' });
        await renewed.writeAtomic(
          'published/invalidation.json',
          JSON.stringify({
            version: 1,
            at: T1,
            reason: 'authorization-revoked',
          }),
        );
        await renewed.close?.();
        expect((await inspectPublicationState(other)).invalidationPending).toBe(true);
        await expect(writeWriterAuthority(other, 'wsl', 'fixture', T1)).rejects.toThrow(
          /publication-in-flight/,
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
