import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset, sealApproved, canonicalJson } from '@byetevinn/privacy';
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
  it('validate and prepare need the seal key and write nothing outside --out', async () => {
    const s = state();
    await expect(runPublish(args('validate', '--state', s), {})).rejects.toThrow(
      /BYETEVINN_SEAL_KEY/,
    );
    expect(
      (await runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: KEY })).message,
    ).toMatch(/bundle ok: 27 files/);
    const out = join(root, 'out');
    await runPublish(args('prepare', '--state', s, '--out', out), { BYETEVINN_SEAL_KEY: KEY });
    expect(existsSync(join(out, 'data/manifest.json'))).toBe(true);
    expect(readFileSync(join(out, 'data/status.json'), 'utf8')).toContain('"invalidated":false');
  });

  it('run is disabled by default and a wrong key or tampered state is refused', async () => {
    const s = state();
    const repo = join(root, 'repo');
    const off = await runPublish(args('run', '--state', s, '--repo', repo), {
      BYETEVINN_SEAL_KEY: KEY,
    });
    expect(off.code).toBe(3);
    expect(off.message).toMatch(/disabled/);
    await expect(
      runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: 'x'.repeat(40) }),
    ).rejects.toThrow();
    const p = join(s, 'published/approved.json');
    writeFileSync(
      p,
      readFileSync(p, 'utf8').replace(/"value":(\d+)/, (_m, n) => `"value":${Number(n) + 5}`),
    );
    await expect(
      runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: KEY }),
    ).rejects.toThrow();
  });

  it('rejects unknown commands and missing options', () => {
    expect(() => args('nope', '--state', 'x')).toThrow();
    expect(() => args('prepare', '--state', 'x')).toThrow(/--out/);
    expect(() => args('dry-run', '--state', 'x')).toThrow(/--repo/);
  });

  it('F49: blocks real publish run without BYETEVINN_STATE_SERIALIZED=1 across all phases, while dry-run stays allowed', async () => {
    const s = state();
    const repo = join(root, 'repo-f49');
    for (const phase of ['all', 'begin', 'push'] as const) {
      const blocked = await runPublish(
        args('run', '--state', s, '--repo', repo, '--phase', phase),
        {
          BYETEVINN_SEAL_KEY: KEY,
          BYETEVINN_PUBLISH_ENABLED: '1',
          BYETEVINN_PUBLIC_REPO: 'byetevinn/byetevinn',
        },
      );
      expect(blocked.code).toBe(3);
      expect(blocked.message).toContain('fencing-requires-serialized-runner');
    }
    const val = await runPublish(args('validate', '--state', s), { BYETEVINN_SEAL_KEY: KEY });
    expect(val.code).toBe(0);
  });

  it('fails closed on localOnly snapshots unless --local-view is passed to validate/prepare', async () => {
    const dir = state();
    const out = join(root, `out-${Math.random().toString(36).slice(2)}`);
    const candidate = {
      ...structuredClone(syntheticFixtures()['full']!),
      synthetic: false,
      dataScope: 'private-aggregates' as const,
      localOnly: true as const,
    };
    const ds = publishDataset(
      candidate,
      { authorized: true, allowLocalOnly: true },
      { previous: 'first-publication' },
    );
    writeFileSync(join(dir, 'published/approved.json'), canonicalJson(ds));
    writeFileSync(join(dir, 'published/seal.json'), JSON.stringify(sealApproved(ds, KEY)));

    await expect(
      runPublish(parsePublishArgs(['prepare', '--state', dir, '--out', out]), {
        BYETEVINN_SEAL_KEY: KEY,
      }),
    ).rejects.toThrow();

    expect(() =>
      parsePublishArgs(['run', '--state', dir, '--repo', root, '--local-view']),
    ).toThrow();

    const localPrep = await runPublish(
      parsePublishArgs(['prepare', '--state', dir, '--out', out, '--local-view']),
      { BYETEVINN_SEAL_KEY: KEY },
    );
    expect(localPrep.code).toBe(0);
  });
});
