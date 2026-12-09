import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkVersionGovernance } from '../checks/check-version.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'byetevinn-ver-'));
afterAll(() => rmSync(tmpRoot, { recursive: true, force: true }));

function makeRepo(version: string, changelog: string, extraMilestoneMismatch = false): string {
  const dir = join(tmpRoot, Math.random().toString(36).slice(2));
  mkdirSync(join(dir, 'docs/governance'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'x', version }));
  writeFileSync(join(dir, 'CHANGELOG.md'), changelog);
  writeFileSync(
    join(dir, 'docs/governance/roadmap-config.json'),
    JSON.stringify({
      releases: [
        { version: 'v0.7.0', milestone: extraMilestoneMismatch ? 99 : 2 },
        { version: 'v0.7.1', milestone: 7 },
        { version: 'v0.7.2', milestone: 8 },
        { version: 'v0.8.0', milestone: 3 },
        { version: 'v0.9.0', milestone: 4 },
        { version: 'v1.0.0-rc.1', milestone: 5 },
        { version: 'v1.0.0', milestone: 1 },
        { version: 'v1.1.0', milestone: 6 },
      ],
    }),
  );
  return dir;
}

describe('checkVersionGovernance', () => {
  it('passes on the repository itself', () => {
    expect(checkVersionGovernance(resolve(import.meta.dirname, '..', '..'))).toEqual([]);
  });

  it('rejects invalid SemVer and missing Unreleased section', () => {
    const dir = makeRepo('bad', '# Changelog\n');
    expect(checkVersionGovernance(dir).join('\n')).toMatch(/not valid SemVer/);
    const dir2 = makeRepo('0.0.0', '# Changelog\n');
    expect(checkVersionGovernance(dir2).join('\n')).toMatch(/Unreleased/);
  });

  it('requires a matching changelog section for release versions', () => {
    const dir = makeRepo('0.7.0', '# Changelog\n\n## Unreleased\n\n- item\n');
    expect(checkVersionGovernance(dir, { requireChangelogEntry: true }).join('\n')).toMatch(
      /missing release section for v0\.7\.0/,
    );
    const dirOk = makeRepo(
      '0.7.0',
      '# Changelog\n\n## Unreleased\n\n## v0.7.0 - 2026-12-08\n\n- release\n',
    );
    expect(checkVersionGovernance(dirOk, { requireChangelogEntry: true })).toEqual([]);
  });

  it('detects milestone mismatch in roadmap-config.json', () => {
    const dir = makeRepo('0.0.0', '# Changelog\n\n## Unreleased\n', true);
    expect(checkVersionGovernance(dir).join('\n')).toMatch(/expected milestone 2/);
  });
});
