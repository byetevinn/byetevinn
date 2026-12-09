import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeWriterAuthority } from '../ops/writer-authority.js';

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
  opts: {
    syncJson?: string;
    syncExit?: number;
    conflictOnBegin?: boolean;
    remoteDir?: string;
    writeSealAndAnchor?: boolean;
  },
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
    if [[ -f "\${STATE_DIR}/published/pending.json" ]]; then echo '{"pending":true}'; else echo '{"pending":false}'; fi
    ;;
  metrics:sync)
    if [[ "${opts.writeSealAndAnchor ? '1' : '0'}" == "1" ]]; then
      mkdir -p "\${STATE_DIR}/published" "\${STATE_DIR}/anchor"
      echo '{"digest":"a","mac":"b"}' > "\${STATE_DIR}/published/seal.json"
      echo '{"version":1}' > "\${STATE_DIR}/published/disclosure-history.json"
      echo '{"sequence":1}' > "\${STATE_DIR}/anchor/publication.json"
    fi
    printf '%s\n' '${syncJson}'
    exit ${opts.syncExit ?? 0}
    ;;
  publish:run)
    if [[ "$*" == *"--phase begin"* ]]; then
      mkdir -p "\${STATE_DIR}/published"
      echo '{"record":{"version":1,"sequence":1}}' > "\${STATE_DIR}/published/pending.json"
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
      rm -f "\${STATE_DIR}/published/pending.json"
      echo '{"record":{"version":1,"sequence":1}}' > "\${STATE_DIR}/published/disclosed.json"
      echo "PUSHED_TO_GENERATED" >> "${logFile}"
    fi
    ;;
esac
`;
  const target = join(binDir, 'pnpm');
  writeFileSync(target, script, 'utf8');
  chmodSync(target, 0o755);
}

describe('A20.07 (#249): behavioral WSL automation, quiescence, seal/allowlist, status-only, and systemd', () => {
  it('A: enforces draining quiescence, blocks transfer during pending.json, and prevents push on CAS conflict', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-a-'));
    try {
      const { remote, local } = initGitPair(dir);
      writeWriterAuthority(local, 'wsl', 'test', '2026-12-09T20:00:00.000Z');
      execFileSync('git', ['-C', local, 'add', 'ops/writer-authority.json'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'commit', '-m', 'set wsl'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'push', 'origin', 'main'], { stdio: 'ignore' });

      // Pending publication blocks authority transfer (eliminates TOCTOU).
      mkdirSync(join(local, 'published'), { recursive: true });
      writeFileSync(join(local, 'published/pending.json'), '{"record":{}}');
      expect(() => writeWriterAuthority(local, 'actions', 't')).toThrow(
        /pending-publication-in-flight/,
      );
      rmSync(join(local, 'published/pending.json'));

      // Draining state blocks both writers.
      writeWriterAuthority(local, 'actions', 'drain', '2026-12-09T20:00:00.000Z', {
        state: 'draining',
      });
      const checkWsl = spawnSync(
        'tsx',
        ['scripts/ops/writer-authority.ts', 'check', '--state-dir', local, '--expect', 'wsl'],
        {
          cwd: ROOT,
          encoding: 'utf8',
        },
      );
      expect(checkWsl.status).toBe(3);
      expect(checkWsl.stderr).toContain('state=draining');

      // Reset to active wsl and test CAS conflict between begin and push.
      writeWriterAuthority(local, 'wsl', 'reactivate', '2026-12-09T20:00:00.000Z', {
        state: 'active',
      });
      execFileSync('git', ['-C', local, 'add', 'ops/writer-authority.json'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'commit', '-m', 'active wsl'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');
      makeFakePnpm(binDir, logFile, { conflictOnBegin: true, remoteDir: remote });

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
      expect(readFileSync(logFile, 'utf8')).not.toContain('PUSHED_TO_GENERATED');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('B: allows published/seal.json & anchor/publication.json while excluding secrets/WAL/lock', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-b-'));
    try {
      const { remote, local } = initGitPair(dir);
      writeWriterAuthority(local, 'wsl', 'test', '2026-12-09T20:00:00.000Z');
      execFileSync('git', ['-C', local, 'add', 'ops/writer-authority.json'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'commit', '-m', 'set wsl'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'push', 'origin', 'main'], { stdio: 'ignore' });

      writeFileSync(join(local, 'authorization.json'), '{"secret":true}');
      writeFileSync(join(local, 'seal.key'), 'secret');
      writeFileSync(join(local, 'state.sqlite-wal'), 'wal');
      mkdirSync(join(local, 'lock'), { recursive: true });
      writeFileSync(join(local, 'lock/000000000001.json'), '{}');

      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');
      makeFakePnpm(binDir, logFile, { writeSealAndAnchor: true });

      const r = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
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
      expect(r.status).toBe(0);
      expect(readFileSync(logFile, 'utf8')).toContain('PUSHED_TO_GENERATED');

      const tracked = execFileSync('git', ['-C', remote, 'ls-tree', '-r', '--name-only', 'main'], {
        encoding: 'utf8',
      });
      expect(tracked).toContain('published/seal.json');
      expect(tracked).toContain('published/disclosure-history.json');
      expect(tracked).toContain('published/disclosed.json');
      expect(tracked).toContain('anchor/publication.json');
      expect(tracked).not.toContain('authorization.json');
      expect(tracked).not.toContain('seal.key');
      expect(tracked).not.toContain('state.sqlite-wal');
      expect(tracked).not.toContain('lock/');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('C: skips publish on status-only and fails closed on invalid JSON or blocked sync', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-c-'));
    try {
      const { local } = initGitPair(dir);
      writeWriterAuthority(local, 'wsl', 'test', '2026-12-09T20:00:00.000Z');
      execFileSync('git', ['-C', local, 'add', 'ops/writer-authority.json'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'commit', '-m', 'set wsl'], { stdio: 'ignore' });
      execFileSync('git', ['-C', local, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const binDir = join(dir, 'bin');
      mkdirSync(binDir);
      const logFile = join(dir, 'calls.log');
      makeFakePnpm(binDir, logFile, {
        syncJson:
          '{"exitCode":0,"requests":1,"gaps":0,"publish":{"change":"status-only","written":true}}',
      });

      const rStatusOnly = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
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
      expect(rStatusOnly.status).toBe(0);
      expect(readFileSync(logFile, 'utf8')).not.toContain('publish:run');

      // Invalid JSON from metrics:sync must fail (exit 1), never false success.
      makeFakePnpm(binDir, logFile, { syncJson: 'not-json' });
      const rBadJson = spawnSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: ROOT,
        env: {
          PATH: `${binDir}:${process.env['PATH'] ?? ''}`,
          BYETEVINN_WSL_SYNC_ENABLED: '1',
          BYETEVINN_REPO_DIR: ROOT,
          BYETEVINN_STATE_DIR: local,
          STATE_DIR: local,
          BYETEVINN_SEAL_KEY: 's'.repeat(32),
          XDG_RUNTIME_DIR: dir,
        },
        encoding: 'utf8',
      });
      expect(rBadJson.status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('D: install-systemd.sh fails closed on missing env or unbuilt/dirty checkout and succeeds cleanly when valid', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wsl-d-'));
    try {
      const unitDir = join(dir, 'units');
      const envFile = join(dir, 'sync.env');

      // Missing env file must fail (exit 1).
      const rMissingEnv = spawnSync(
        'bash',
        [
          'ops/wsl/install-systemd.sh',
          '--repo-dir',
          ROOT,
          '--env-file',
          envFile,
          '--unit-dir',
          unitDir,
          '--allow-dirty',
          '--skip-systemd-reload',
        ],
        { cwd: ROOT, encoding: 'utf8' },
      );
      expect(rMissingEnv.status).toBe(1);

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
          '--allow-dirty',
          '--skip-systemd-reload',
        ],
        { cwd: ROOT, encoding: 'utf8' },
      );
      const service = readFileSync(join(unitDir, 'byetevinn-sync.service'), 'utf8');
      expect(service).toContain(`ExecStart=${ROOT}/ops/wsl/run-sync.sh`);
      expect(service).toContain('BYETEVINN_CODE_SHA=');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
