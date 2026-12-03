import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset, sealApproved } from '@byetevinn/privacy';
import { parsePublishArgs, runPublish } from '../publish/publish.js';

const KEY = 'p'.repeat(40);
const root = mkdtempSync(join(tmpdir(), 'pubcli-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function state(): string {
  const dir = join(root, `state-${Math.random().toString(36).slice(2)}`);
  mkdirSync(join(dir, 'published'), { recursive: true });
  const candidate = {
    ...structuredClone(syntheticFixtures()['full']!),
    synthetic: false,
    dataScope: 'private-aggregates' as const,
  };
  const approved = publishDataset(
    candidate,
    { authorized: true },
    { previous: 'first-publication' },
  );
  writeFileSync(join(dir, 'published/approved.json'), JSON.stringify(approved));
  writeFileSync(join(dir, 'published/seal.json'), JSON.stringify(sealApproved(approved, KEY)));
  return dir;
}
const args = (...a: string[]) => parsePublishArgs(a);

describe('publish CLI (safe defaults)', () => {
  it('validate and prepare need the seal key and write nothing outside --out', () => {
    const s = state();
    expect(() => runPublish(args('validate', '--state', s), {})).toThrow(/BYETEVINN_SEAL_KEY/);
    expect(runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: KEY })).toMatch(
      /bundle ok: 27 files/,
    );
    const out = join(root, 'out');
    runPublish(args('prepare', '--state', s, '--out', out), { BYETEVINN_SEAL_KEY: KEY });
    expect(existsSync(join(out, 'data/manifest.json'))).toBe(true);
    expect(readFileSync(join(out, 'data/status.json'), 'utf8')).toContain('"invalidated":false');
  });

  it('run is disabled by default and a wrong key or tampered state is refused', () => {
    const s = state();
    const repo = join(root, 'repo');
    expect(() =>
      runPublish(args('run', '--state', s, '--repo', repo), { BYETEVINN_SEAL_KEY: KEY }),
    ).toThrow(/disabled/);
    expect(() =>
      runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: 'x'.repeat(40) }),
    ).toThrow();
    const p = join(s, 'published/approved.json');
    writeFileSync(
      p,
      readFileSync(p, 'utf8').replace(/"value":(\d+)/, (_m, n) => `"value":${Number(n) + 5}`),
    );
    expect(() => runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: KEY })).toThrow();
  });

  it('rejects unknown commands and missing options', () => {
    expect(() => args('nope', '--state', 'x')).toThrow();
    expect(() => args('prepare', '--state', 'x')).toThrow(/--out/);
    expect(() => args('dry-run', '--state', 'x')).toThrow(/--repo/);
  });
});
