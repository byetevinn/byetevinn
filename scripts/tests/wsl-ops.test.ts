import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../..');

describe('A20.07 (#249): WSL automation units, fail-closed guard, and single-writer invariants', () => {
  it('run-sync.sh fails closed (exit 3) when BYETEVINN_WSL_SYNC_ENABLED is not 1', () => {
    let exitCode = 0;
    let stderr = '';
    try {
      execFileSync('bash', ['ops/wsl/run-sync.sh'], {
        cwd: ROOT,
        env: { PATH: process.env['PATH'] ?? '', BYETEVINN_WSL_SYNC_ENABLED: '0' },
        encoding: 'utf8',
      });
    } catch (e: unknown) {
      const err = e as { status?: number; stderr?: string };
      exitCode = err.status ?? 1;
      stderr = err.stderr ?? '';
    }
    expect(exitCode).toBe(3);
    expect(stderr).toContain('BYETEVINN_WSL_SYNC_ENABLED!=1');
  });

  it('uses flock serialization, excludes lock/, and never force-pushes in run-sync.sh', () => {
    const script = readFileSync(resolve(ROOT, 'ops/wsl/run-sync.sh'), 'utf8');
    expect(script).toContain('flock -n 9');
    expect(script).toContain('pull --ff-only');
    expect(script).toContain(':(exclude)lock');
    expect(script).toContain('BYETEVINN_SERIALIZED_RUNNER=1');
    expect(script).not.toContain('--force');
    expect(script).not.toContain(' -f ');
  });

  it('systemd timer and service target 5-min user cadence without hardcoded secrets', () => {
    const service = readFileSync(resolve(ROOT, 'ops/wsl/byetevinn-sync.service'), 'utf8');
    const timer = readFileSync(resolve(ROOT, 'ops/wsl/byetevinn-sync.timer'), 'utf8');
    const install = readFileSync(resolve(ROOT, 'ops/wsl/install-systemd.sh'), 'utf8');
    const uninstall = readFileSync(resolve(ROOT, 'ops/wsl/uninstall-systemd.sh'), 'utf8');

    expect(service).toContain('Type=oneshot');
    expect(service).toContain('EnvironmentFile=%h/.config/byetevinn/sync.env');
    expect(timer).toContain('OnUnitActiveSec=5min');
    expect(timer).toContain('Persistent=true');
    expect(install).toContain('systemctl --user daemon-reload');
    expect(install).not.toMatch(/^\s*systemctl\b.*\benable\b/m); // install does not auto-start before N3 gate
    expect(uninstall).toContain('systemctl --user disable --now');
  });
});
