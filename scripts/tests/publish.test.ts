import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset, sealApproved, canonicalJson } from '@byetevinn/privacy';
import { openStateFs } from '@byetevinn/storage';
import { deriveRemoteAuthorization } from '../ops/derive-authorization.js';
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

  it('validate and prepare read published state from state.sqlite when present', async () => {
    const dir = join(root, `sqlite-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(dir, 'published'), { recursive: true });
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
    const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
    await fs.writeAtomic('published/approved.json', canonicalJson(ds));
    await fs.writeAtomic('published/seal.json', JSON.stringify(sealApproved(ds, KEY)));
    await fs.close?.();
    writeFileSync(join(dir, 'published/approved.json'), '{"corrupt":true}');

    const val = await runPublish(args('validate', '--state', dir, '--local-view'), {
      BYETEVINN_SEAL_KEY: KEY,
    });
    expect(val.code).toBe(0);

    const out = join(root, `sqlite-out-${Math.random().toString(36).slice(2)}`);
    const prep = await runPublish(args('prepare', '--state', dir, '--out', out, '--local-view'), {
      BYETEVINN_SEAL_KEY: KEY,
    });
    expect(prep.code).toBe(0);
    const staged = JSON.parse(readFileSync(join(out, 'data/approved.json'), 'utf8'));
    expect(staged.generatedAt).toBe(ds.generatedAt);
  });

  it('isolated dry-run with derived remote auth enforces private-aggregates month/year without daily or identifiers', async () => {
    const { auth } = deriveRemoteAuthorization(
      {
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:2', 'official:me', 'account:me'],
        disclose: ['repo:1', 'repo:2', 'official:me', 'account:me'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:2': { private: true, ownerLogin: 'me' },
          'official:me': { private: false, ownerLogin: 'me' },
        },
        gitPaths: { 'repo:1': '/secret/local/path' },
        dailyGranularity: true,
        officialAggregate: 'acknowledged',
        purpose: 'local-only',
        accountActivity: true,
      },
      { dailyGranularity: false },
    );
    expect(auth.purpose).toBe('public');
    expect(auth.dailyGranularity).toBe(false);
    expect(auth.officialAggregate).toBe('withheld');
    expect(auth.discloseOwnPrivateAggregates).toBe(true);

    const dir = join(root, `drv-${Math.random().toString(36).slice(2)}`);
    mkdirSync(join(dir, 'published'), { recursive: true });
    const base = structuredClone(syntheticFixtures()['full']!);
    const candidate = {
      ...base,
      synthetic: false,
      dataScope: 'private-aggregates' as const,
      granularity: {
        day: 'unavailable' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
      periods: base.periods.filter((p) => p.period.granularity !== 'day'),
    };
    const ds = publishDataset(
      candidate,
      { authorized: auth.authorized },
      { previous: 'first-publication' },
    );
    writeFileSync(join(dir, 'published/approved.json'), canonicalJson(ds));
    writeFileSync(join(dir, 'published/seal.json'), JSON.stringify(sealApproved(ds, KEY)));

    const bare = join(root, `bare-${Math.random().toString(36).slice(2)}.git`);
    const repo = join(root, `repo-${Math.random().toString(36).slice(2)}`);
    execFileSync('git', ['init', '--bare', bare]);
    execFileSync('git', ['clone', bare, repo]);
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: repo });
    execFileSync('git', ['checkout', '--orphan', 'generated'], { cwd: repo });
    execFileSync('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: repo });
    execFileSync('git', ['push', '-u', 'origin', 'generated'], { cwd: repo });

    const dry = await runPublish(args('dry-run', '--state', dir, '--repo', repo), {
      BYETEVINN_SEAL_KEY: KEY,
    });
    expect(dry.code).toBe(0);
    expect(dry.message).toMatch(/dry-run: 27 changed, 0 removed/);
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(false);

    const out = join(root, `drv-out-${Math.random().toString(36).slice(2)}`);
    await runPublish(args('prepare', '--state', dir, '--out', out), { BYETEVINN_SEAL_KEY: KEY });
    const stagedRaw = readFileSync(join(out, 'data/approved.json'), 'utf8');
    const staged = JSON.parse(stagedRaw);
    expect(staged.dataScope).toBe('private-aggregates');
    expect(staged.granularity).toEqual({
      day: 'unavailable',
      month: 'available',
      year: 'available',
    });
    expect(staged.localOnly).toBeUndefined();
    expect(
      staged.periods.some(
        (p: { period: { granularity: string } }) => p.period.granularity === 'day',
      ),
    ).toBe(false);
    expect(stagedRaw).not.toMatch(/repo:1|repo:2|account:|\/secret\/local\/path|local-only/);
  });
});
