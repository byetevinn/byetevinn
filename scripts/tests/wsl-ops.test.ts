import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readWriterAuthority, writeWriterAuthority } from '../ops/writer-authority.js';

const ROOT = resolve(import.meta.dirname, '../..');

function initGitPair(dir: string): { remote: string; local: string } {
  const remote = join(dir, 'remote.git');
  const local = join(dir, 'local');
  execFileSync('git', ['init', '--bare', '-b', 'main', remote], { stdio: 'ignore' });
  execFileSync('git', ['clone', remote, local], { stdio: 'ignore' });
  execFileSync('git', ['-C', local, 'config', 'user.name', 'test'], { stdio: 'ignore' });
  execFileSync('git', ['-C', local, 'config', 'user.email', 'test@example.com'], {
    stdio: 'ignore',
  });
  writeFileSync(join(local, 'manifest.json'), '{"version":1,"generation":1,"partitions":{}}\n');
  execFileSync('git', ['-C', local, 'add', 'manifest.json'], { stdio: 'ignore' });
  execFileSync('git', ['-C', local, 'commit', '-m', 'init'], { stdio: 'ignore' });
  execFileSync('git', ['-C', local, 'push', '-u', 'origin', 'main'], { stdio: 'ignore' });
  return { remote, local };
}

function makeFakePnpm(
  binDir: string,
  logFile: string,
  behavior: { syncWritten?: boolean; conflictOnBegin?: boolean; remoteDir?: string },
): void {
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
    echo '{"pending":false}'
    ;;
  metrics:sync)
    echo '{"exitCode":0,"requests":1,"gaps":0,"publish":{"change":"content","written":${behavior.syncWritten ? 'true' : 'false'}}}'
    ;;
  publish:run)
    if [[ "$*" == *"--phase begin"* ]]; then
      mkdir -p "\${STATE_DIR}/published"
      echo '{"record":{"version":1,"sequence":1}}' > "\${STATE_DIR}/published/pending.json"
      if [[ "${behavior.conflictOnBegin ? '1' : '0'}" == "1" ]]; then
        # Simulate concurrent remote writer pushing to origin/main before WSL's CAS push!
        TMP_COMP=$(mktemp -d)
        git clone -q "${behavior.remoteDir ?? ''}" "$TMP_COMP"
        git -C "$TMP_COMP" config user.name "actions"
        git -C "$TMP_COMP" config user.email "actions@example.com"
        echo '{"version":1,"activeWriter":"actions","generation":99,"updatedAt":"2026-12-09T20:00:00Z","updatedBy":"actions"}' > "$TMP_COMP/ops/writer-authority.json"
        git -C "$TMP_COMP" add ops/writer-authority.json
        git -C "$TMP_COMP" commit -q -m "concurrent actions"
        git -C "$TMP_COMP" push -q origin main
        rm -rf "$TMP_COMP"
      fi
    elif [[ "$*" == *"--phase push"* ]]; then
      echo "PUSHED_TO_GENERATED" >> "${logFile}"
    fi
    ;;
esac
`;
  const target = join(binDir, 'pnpm');
  writeFileSync(target, script, 'utf8');
  chmodSync(target, 0o755);
}

describe('A20.07 (#249): behavioral WSL automation, global authority, CAS, and allowlist', () => {
  it('writer-authority defaults to actions, blocks wsl when inactive, and fails closed on corruption', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wa-'));
    try {
      const def = readWriterAuthority(dir);
      expect(def.exists).toBe(false);
      expect(def.authority.activeWriter).toBe('actions');

      const next = writeWriterAuthority(dir, 'wsl', 'test', '2026-12-09T20:00:00.000Z');
      expect(next.generation).toBe(1);
      expect(next.activeWriter).toBe('wsl');

      writeFileSync(join(dir, 'ops/writer-authority.json'), '{broken');
      const bad = readWriterAuthority(dir);
      expect(bad.corrupted).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('run-sync.sh blocks when disabled or when global authority belongs to actions (F1/F2)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-block-'));
    try {
      const rDisabled = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: ROOT,
        env: { PATH: process.env['PATH'] ?? '', BYETEVINN_WSL_SYNC_ENABLED: '0' },
        encoding: 'utf8',
      });
      expect(rDisabled.status).toBe(3);

      const { local } = initGitPair(dir);
      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');
      makeFakePnpm(binDir, logFile, {});

      // Authority defaults to 'actions', so WSL must exit 3 before calling metrics:sync.
      const rAuth = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: ROOT,
        env: {
          PATH: `${binDir}:${process.env['PATH'] ?? ''}`,
          BYETEVINN_WSL_SYNC_ENABLED: '1',
          BYETEVINN_REPO_DIR: ROOT,
          BYETEVINN_STATE_DIR: local,
          BYETEVINN_SEAL_KEY: 's'.repeat(32),
          XDG_RUNTIME_DIR: dir,
        },
        encoding: 'utf8',
      });
      expect(rAuth.status).toBe(3);
      expect(rAuth.stderr).toContain('writer-authority=actions');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F2/F3/F4: exports BYETEVINN_STATE_SERIALIZED=1, aborts push on CAS conflict, and excludes forbidden files', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-cas-'));
    try {
      const { remote, local } = initGitPair(dir);
      writeWriterAuthority(local, 'wsl', 'test', '2026-12-09T20:00:00.000Z');
      execFileSync('git', ['-C', local, 'add', 'ops/writer-authority.json'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'commit', '-m', 'set wsl'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'push', 'origin', 'main'], { stdio: 'ignore' });

      // Place forbidden/sensitive files in STATE_DIR; none may ever be committed/pushed.
      writeFileSync(join(local, 'authorization.json'), '{"secret":true}');
      writeFileSync(join(local, 'seal.key'), 'secret');
      writeFileSync(join(local, 'state.sqlite-wal'), 'wal');
      mkdirSync(join(local, 'lock'), { recursive: true });
      writeFileSync(join(local, 'lock/000000000001.json'), '{}');

      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');
      makeFakePnpm(binDir, logFile, {
        syncWritten: true,
        conflictOnBegin: true,
        remoteDir: remote,
      });

      const rConflict = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: ROOT,
        env: {
          PATH: `${binDir}:${process.env['PATH'] ?? ''}`,
          BYETEVINN_WSL_SYNC_ENABLED: '1',
          BYETEVINN_REPO_DIR: ROOT,
          BYETEVINN_STATE_DIR: local,
          STATE_DIR: local,
          BYETEVINN_PUBLIC_DIR: join(dir, 'pub'),
          BYETEVINN_PUBLISH_ENABLED: '1',
          BYETEVINN_SEAL_KEY: 's'.repeat(32),
          XDG_RUNTIME_DIR: dir,
        },
        encoding: 'utf8',
      });
      expect(rConflict.status).toBe(5);
      const calls = readFileSync(logFile, 'utf8');
      expect(calls).toContain('SERIALIZED=1 ARGS=--silent metrics:sync');
      expect(calls).toContain('--phase begin');
      // Critical F3 invariant: CAS conflict after begin MUST prevent --phase push!
      expect(calls).not.toContain('PUSHED_TO_GENERATED');

      // Critical F4 invariant: none of the forbidden files are tracked in git!
      const tracked = execFileSync('git', ['-C', local, 'ls-files'], { encoding: 'utf8' });
      expect(tracked).not.toContain('authorization.json');
      expect(tracked).not.toContain('seal.key');
      expect(tracked).not.toContain('state.sqlite-wal');
      expect(tracked).not.toContain('lock/');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('F5: install-systemd.sh pins operational checkout and env without auto-enabling timer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-inst-'));
    try {
      const unitDir = join(dir, 'units');
      const envFile = join(dir, 'sync.env');
      writeFileSync(envFile, 'BYETEVINN_WSL_SYNC_ENABLED=0\n', 'utf8');

      execFileSync(
        'bash',
        [
          'ops/wsl/install-systemd.sh',
          '--repo-dir',
          ROOT,
          '--env-file',
          envFile,
          '--unit-dir',
          unitDir,
        ],
        { cwd: ROOT, encoding: 'utf8' },
      );

      const service = readFileSync(join(unitDir, 'byetevinn-sync.service'), 'utf8');
      const timer = readFileSync(join(unitDir, 'byetevinn-sync.timer'), 'utf8');
      expect(service).toContain(`ExecStart=${ROOT}/ops/wsl/run-sync.sh`);
      expect(service).toContain(`EnvironmentFile=${envFile}`);
      expect(service).not.toContain('__REPO_DIR__');
      expect(timer).toContain('OnUnitActiveSec=5min');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
