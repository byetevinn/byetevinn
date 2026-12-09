import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { openStateFs } from '@byetevinn/storage';
import { writeWriterAuthority } from '../ops/writer-authority.js';

const ROOT = resolve(import.meta.dirname, '../..');
const HEX = 'a'.repeat(64);
const SHA1 = '1'.repeat(40);

function initStateGitPair(dir: string): { remote: string; localA: string; localB: string } {
  const remote = join(dir, 'state-remote.git');
  const localA = join(dir, 'state-a');
  const localB = join(dir, 'state-b');
  execFileSync('git', ['init', '--bare', '-b', 'main', remote], { stdio: 'ignore' });
  execFileSync('git', ['clone', remote, localA], { stdio: 'ignore' });
  execFileSync('git', ['-C', localA, 'config', 'user.name', 'wsl'], { stdio: 'ignore' });
  execFileSync('git', ['-C', localA, 'config', 'user.email', 'wsl@example.com'], {
    stdio: 'ignore',
  });
  writeFileSync(join(localA, 'manifest.json'), '{"version":1,"generation":1,"partitions":{}}\n');
  execFileSync('git', ['-C', localA, 'add', 'manifest.json'], { stdio: 'ignore' });
  execFileSync('git', ['-C', localA, 'commit', '-m', 'init'], { stdio: 'ignore' });
  execFileSync('git', ['-C', localA, 'push', '-u', 'origin', 'main'], { stdio: 'ignore' });

  execFileSync('git', ['clone', remote, localB], { stdio: 'ignore' });
  execFileSync('git', ['-C', localB, 'config', 'user.name', 'actions'], { stdio: 'ignore' });
  execFileSync('git', ['-C', localB, 'config', 'user.email', 'actions@example.com'], {
    stdio: 'ignore',
  });
  return { remote, localA, localB };
}

function initPinnedOperationalRepo(dir: string): { repoDir: string; sha: string } {
  const repoDir = join(dir, 'op-repo');
  mkdirSync(join(repoDir, 'ops/wsl'), { recursive: true });
  mkdirSync(join(repoDir, 'apps/collector/dist'), { recursive: true });
  writeFileSync(join(repoDir, 'package.json'), '{"name":"op-test"}\n');
  writeFileSync(join(repoDir, 'apps/collector/dist/index.js'), '// built\n');
  for (const f of [
    'run-sync.sh',
    'install-systemd.sh',
    'byetevinn-sync.service',
    'byetevinn-sync.timer',
    'transfer-authority.sh',
  ]) {
    cpSync(join(ROOT, 'ops/wsl', f), join(repoDir, 'ops/wsl', f));
  }
  execFileSync('git', ['init', '-b', 'main', repoDir], { stdio: 'ignore' });
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'op'], { stdio: 'ignore' });
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'op@example.com'], {
    stdio: 'ignore',
  });
  execFileSync('git', ['-C', repoDir, 'add', '.'], { stdio: 'ignore' });
  execFileSync('git', ['-C', repoDir, 'commit', '-m', 'op'], { stdio: 'ignore' });
  const sha = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  return { repoDir, sha };
}

function makeFakePnpm(
  binDir: string,
  logFile: string,
  opts: { syncJson?: string; conflictOnBegin?: boolean; remoteDir?: string } = {},
): void {
  const syncJson =
    opts.syncJson ??
    '{"exitCode":0,"requests":1,"gaps":0,"publish":{"change":"content","written":true}}';
  const script = `#!/usr/bin/env bash
set -euo pipefail
echo "SERIALIZED=\${BYETEVINN_STATE_SERIALIZED:-unset} ARGS=$*" >> "${logFile}"
shift || true
if [[ "\${1:-}" == "exec" ]]; then shift; fi
if [[ "\${1:-}" == "tsx" ]]; then shift; fi
case "\${1:-}" in
  scripts/ops/writer-authority.ts)
    shift
    exec "$(command -v tsx)" "${ROOT}/scripts/ops/writer-authority.ts" "$@"
    ;;
  scripts/ops/pending-publish.ts)
    shift
    exec "$(command -v tsx)" "${ROOT}/scripts/ops/pending-publish.ts" "$@"
    ;;
  metrics:sync)
    printf '%s\n' '${syncJson}'
    ;;
  publish:run)
    if [[ "$*" == *"--phase begin"* ]]; then
      node --input-type=module -e '
        import { openStateFs } from "${ROOT}/packages/storage/dist/index.js";
        const fs = openStateFs(process.argv[1], { BYETEVINN_STATE_BACKEND: "sqlite" });
        await fs.writeAtomic("published/pending.json", JSON.stringify({ record: { version: 1, sequence: 1 } }));
        await fs.close?.();
      ' "\${STATE_DIR}"
      if [[ "${opts.conflictOnBegin ? '1' : '0'}" == "1" ]]; then
        TMP_COMP=$(mktemp -d)
        git clone -q "${opts.remoteDir ?? ''}" "$TMP_COMP"
        git -C "$TMP_COMP" config user.name "actions"
        git -C "$TMP_COMP" config user.email "actions@example.com"
        mkdir -p "$TMP_COMP/ops"
        echo '{"version":1,"activeWriter":"actions","state":"active","generation":99,"updatedAt":"2026-12-09T20:00:00Z","updatedBy":"actions"}' > "$TMP_COMP/ops/writer-authority.json"
        git -C "$TMP_COMP" add ops/writer-authority.json
        git -C "$TMP_COMP" commit -q -m "concurrent actions"
        git -C "$TMP_COMP" push -q origin main
        rm -rf "$TMP_COMP"
      fi
    elif [[ "$*" == *"--phase push"* ]]; then
      node --input-type=module -e '
        import { openStateFs } from "${ROOT}/packages/storage/dist/index.js";
        const fs = openStateFs(process.argv[1], { BYETEVINN_STATE_BACKEND: "sqlite" });
        await fs.remove("published/pending.json");
        await fs.close?.();
      ' "\${STATE_DIR}"
      echo "PUSHED_TO_GENERATED" >> "${logFile}"
    fi
    ;;
esac
`;
  const target = join(binDir, 'pnpm');
  writeFileSync(target, script, 'utf8');
  chmodSync(target, 0o755);
}

describe('A20.07 (#249): real SQLite StateFs, authority TOCTOU, status-only, and pinned SHA', () => {
  it('F1: blocks authority transfer when pending.json or in-flight invalidation.json is inside state.sqlite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-f1-sqlite-'));
    try {
      const { localA } = initStateGitPair(dir);
      await writeWriterAuthority(localA, 'wsl', 'init', '2026-12-09T20:00:00.000Z');

      // Write pending.json ONLY inside state.sqlite (no physical published/pending.json file!).
      const fs1 = openStateFs(localA, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs1.writeAtomic('published/pending.json', JSON.stringify({ record: { version: 1 } }));
      await fs1.close?.();
      await expect(writeWriterAuthority(localA, 'actions', 't')).rejects.toThrow(
        /publication-in-flight/,
      );

      // Remove pending.json, write in-flight invalidation.json + disclosed(state='disclosed') inside state.sqlite.
      const fs2 = openStateFs(localA, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs2.remove('published/pending.json');
      await fs2.writeAtomic(
        'published/invalidation.json',
        JSON.stringify({ version: 1, at: '2026-12-09T20:00:00Z', reason: 'manual' }),
      );
      await fs2.writeAtomic(
        'published/disclosed.json',
        JSON.stringify({
          record: {
            version: 1,
            sequence: 1,
            snapshotSha256: HEX,
            manifestSha256: HEX,
            authorizationHash: HEX,
            methodologyVersion: '1.0.0',
            at: '2026-12-09T19:00:00Z',
            commit: SHA1,
            state: 'disclosed',
          },
          dataset: syntheticDataset(),
        }),
      );
      await fs2.close?.();
      await expect(writeWriterAuthority(localA, 'actions', 't')).rejects.toThrow(
        /publication-in-flight/,
      );

      // Once withdrawal is confirmed (disclosed.record.state === 'invalidated'), transfer succeeds.
      const fs3 = openStateFs(localA, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs3.writeAtomic(
        'published/disclosed.json',
        JSON.stringify({
          record: {
            version: 1,
            sequence: 1,
            snapshotSha256: HEX,
            manifestSha256: HEX,
            authorizationHash: HEX,
            methodologyVersion: '1.0.0',
            at: '2026-12-09T20:01:00Z',
            commit: SHA1,
            state: 'invalidated',
          },
          dataset: syntheticDataset(),
        }),
      );
      await fs3.close?.();
      const transferred = await writeWriterAuthority(
        localA,
        'actions',
        't',
        '2026-12-09T20:02:00.000Z',
      );
      expect(transferred.activeWriter).toBe('actions');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F1+F2: CAS conflict before push aborts public push and real pending-publish skips status-only in state.sqlite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-f1-f2-'));
    try {
      const { repoDir, sha } = initPinnedOperationalRepo(dir);
      const { remote, localA } = initStateGitPair(dir);
      await writeWriterAuthority(localA, 'wsl', 'test', '2026-12-09T20:00:00.000Z');

      // Seed state.sqlite with identical approved & disclosed -> pending-publish must say needsPublish: false.
      const ds = syntheticDataset();
      const fs = openStateFs(localA, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs.writeAtomic('published/approved.json', JSON.stringify(ds));
      await fs.writeAtomic(
        'published/disclosed.json',
        JSON.stringify({
          record: {
            version: 1,
            sequence: 1,
            snapshotSha256: HEX,
            manifestSha256: HEX,
            authorizationHash: HEX,
            methodologyVersion: '1.0.0',
            at: '2026-12-09T19:00:00Z',
            commit: SHA1,
            state: 'disclosed',
          },
          dataset: ds,
        }),
      );
      await fs.close?.();
      execFileSync('git', ['-C', localA, 'add', 'ops/writer-authority.json', 'state.sqlite'], {
        stdio: 'ignore',
      });
      execFileSync('git', ['-C', localA, 'commit', '-m', 'seed wsl sqlite'], { stdio: 'ignore' });
      execFileSync('git', ['-C', localA, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');

      // 1) status-only with identical SQLite approved/disclosed -> no publish:run!
      makeFakePnpm(binDir, logFile, {
        syncJson:
          '{"exitCode":0,"requests":1,"gaps":0,"publish":{"change":"status-only","written":true}}',
      });
      const rStatus = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: repoDir,
        env: {
          PATH: `${binDir}:${process.env['PATH'] ?? ''}`,
          BYETEVINN_WSL_SYNC_ENABLED: '1',
          BYETEVINN_CODE_SHA: sha,
          BYETEVINN_REPO_DIR: repoDir,
          BYETEVINN_STATE_DIR: localA,
          STATE_DIR: localA,
          BYETEVINN_PUBLIC_DIR: join(dir, 'pub'),
          BYETEVINN_PUBLISH_ENABLED: '1',
          BYETEVINN_SEAL_KEY: 's'.repeat(32),
          XDG_RUNTIME_DIR: dir,
        },
        encoding: 'utf8',
      });
      expect(rStatus.status).toBe(0);
      expect(readFileSync(logFile, 'utf8')).not.toContain('publish:run');

      // 2) content change + concurrent authority transfer during begin -> CAS fails (exit 5), never pushes to generated!
      makeFakePnpm(binDir, logFile, { conflictOnBegin: true, remoteDir: remote });
      const rConflict = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: repoDir,
        env: {
          PATH: `${binDir}:${process.env['PATH'] ?? ''}`,
          BYETEVINN_WSL_SYNC_ENABLED: '1',
          BYETEVINN_CODE_SHA: sha,
          BYETEVINN_REPO_DIR: repoDir,
          BYETEVINN_STATE_DIR: localA,
          STATE_DIR: localA,
          BYETEVINN_PUBLIC_DIR: join(dir, 'pub'),
          BYETEVINN_PUBLISH_ENABLED: '1',
          BYETEVINN_SEAL_KEY: 's'.repeat(32),
          XDG_RUNTIME_DIR: dir,
        },
        encoding: 'utf8',
      });
      expect(rConflict.status).toBe(5);
      expect(readFileSync(logFile, 'utf8')).not.toContain('PUSHED_TO_GENERATED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F3: run-sync.sh blocks missing/divergent BYETEVINN_CODE_SHA and dirty operational checkout', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-f3-sha-'));
    try {
      const { repoDir, sha } = initPinnedOperationalRepo(dir);
      const { localA } = initStateGitPair(dir);

      const baseEnv = {
        PATH: process.env['PATH'] ?? '',
        BYETEVINN_WSL_SYNC_ENABLED: '1',
        BYETEVINN_REPO_DIR: repoDir,
        BYETEVINN_STATE_DIR: localA,
        BYETEVINN_SEAL_KEY: 's'.repeat(32),
        XDG_RUNTIME_DIR: dir,
      };

      const rMissing = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: repoDir,
        env: baseEnv,
        encoding: 'utf8',
      });
      expect(rMissing.status).toBe(3);
      expect(rMissing.stderr).toContain('BYETEVINN_CODE_SHA');

      const rWrong = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: repoDir,
        env: { ...baseEnv, BYETEVINN_CODE_SHA: '0'.repeat(40) },
        encoding: 'utf8',
      });
      expect(rWrong.status).toBe(3);
      expect(rWrong.stderr).toContain('!= BYETEVINN_CODE_SHA');

      writeFileSync(join(repoDir, 'untracked.txt'), 'dirty');
      const rDirty = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: repoDir,
        env: { ...baseEnv, BYETEVINN_CODE_SHA: sha },
        encoding: 'utf8',
      });
      expect(rDirty.status).toBe(3);
      expect(rDirty.stderr).toContain('uncommitted or untracked');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
