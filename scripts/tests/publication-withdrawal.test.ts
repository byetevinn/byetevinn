import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createNodeFs } from '@byetevinn/storage';
import { main } from '../../apps/collector/src/cli/cli.js';
import {
  readDisclosure,
  readInvalidation,
} from '../../apps/collector/src/publication/disclosure.js';
import { readStatus } from '../../apps/dashboard/src/shared/data/remote-probe.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';
import { cli, cliAt, KEY, NOW, pinOf, publicRepo, root, stateDir } from './helpers/live-harness.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ENV = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
const NEW_KEY = 'n'.repeat(40);

async function published() {
  const state = stateDir();
  expect([0, 2]).toContain(await cli(state, ENV));
  const repo = publicRepo();
  const fs = createNodeFs(state);
  const pub = (cmd: string, key: string | null = KEY) =>
    runPublish(parsePublishArgs([cmd, '--state', state, '--repo', repo]), {
      ...(key && { BYETEVINN_SEAL_KEY: key }),
      BYETEVINN_PUBLISH_ENABLED: '1',
      ...(cmd === 'run' && { BYETEVINN_STATE_SERIALIZED: '1' }),
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
    });
  expect((await pub('run')).message).toMatch(/^published/);
  const revoke = async () => {
    writeFileSync(
      join(state, 'authorization.json'),
      JSON.stringify({
        login: 'me',
        authorized: false,
        collect: ['repo:1'],
        disclose: ['repo:1'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    expect(await cli(state, ENV)).toBe(3);
    expect(await readInvalidation(fs)).not.toBeNull();
  };
  return { state, repo, fs, pub, revoke };
}
const status = (repo: string) => JSON.parse(readFileSync(join(repo, 'data/status.json'), 'utf8'));
const withdrawn = (repo: string) => {
  expect(existsSync(join(repo, 'data/approved.json'))).toBe(false);
  expect(existsSync(join(repo, 'svg'))).toBe(false);
  expect(status(repo)).toMatchObject({ invalidated: true, status: 'unavailable' });
};

describe('F46: an untrusted artifact cannot stop an authorized withdrawal', () => {
  it.each([
    ['seal file missing', (s: string) => rmSync(join(s, 'published/seal.json'))],
    ['snapshot corrupted', (s: string) => writeFileSync(join(s, 'published/approved.json'), '{x')],
    [
      'seal replaced by a wrong one',
      (s: string) => writeFileSync(join(s, 'published/seal.json'), '{"v":1,"seal":"00"}'),
    ],
    ['snapshot unreadable (removed)', (s: string) => rmSync(join(s, 'published/approved.json'))],
  ])('revoked + %s -> still withdrawn', async (_n, damage) => {
    const { state, repo, pub, revoke } = await published();
    await revoke();
    damage(state);
    expect((await pub('run')).message).toMatch(/^invalidated/);
    withdrawn(repo);
  });

  it('a rotated seal key does not block the withdrawal, and a newer snapshot under the new key re-enables publication', async () => {
    const { state, repo, pub, revoke } = await published();
    await revoke();
    expect((await pub('run', NEW_KEY)).message).toMatch(/^invalidated/); // old seal does not verify
    withdrawn(repo);
    // authorization restored + a fresh sync sealed with the new key
    writeFileSync(
      join(state, 'authorization.json'),
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1'],
        disclose: ['repo:1'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    expect([0, 2]).toContain(
      await cliAt(NOW + 2 * 86_400_000, state, { ...ENV, BYETEVINN_SEAL_KEY: NEW_KEY }),
    );
    const r = await runPublish(
      parsePublishArgs(['run', '--state', state, '--repo', repo]),
      {
        BYETEVINN_SEAL_KEY: NEW_KEY,
        BYETEVINN_PUBLISH_ENABLED: '1',
        BYETEVINN_STATE_SERIALIZED: '1',
        BYETEVINN_PUBLIC_REPO: pinOf(repo),
      },
      new Date(Date.now() + 3 * 86_400_000).toISOString(),
    );
    expect(r.message).toMatch(/^published/);
    expect(status(repo).invalidated).toBe(false);
  });

  it('manual invalidation needs no seal key, is recorded under the lease, and an unreadable record is read as withdraw', async () => {
    const { state, repo, fs, pub } = await published();
    expect((await pub('invalidate', null)).message).toMatch(/^invalidated/);
    withdrawn(repo);
    expect((await readInvalidation(fs))?.reason).toBe('manual');
    // a corrupt invalidation record + corrupt disclosure record: fail closed, history not rewritten
    const { state: s2, repo: r2, pub: p2 } = await published();
    writeFileSync(join(s2, 'published/invalidation.json'), 'garbage');
    writeFileSync(join(s2, 'published/disclosed.json'), 'garbage');
    expect((await p2('run')).message).toMatch(/^invalidated/);
    withdrawn(r2);
    expect(readFileSync(join(s2, 'published/disclosed.json'), 'utf8')).toBe('garbage');
    void state;
  });

  it('publishing data still requires a valid seal: no key, wrong key and bad seal never publish', async () => {
    const { repo, pub } = await published();
    await expect(pub('run', null)).rejects.toThrow(/BYETEVINN_SEAL_KEY/);
    await expect(pub('run', NEW_KEY)).rejects.toThrow();
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(true); // untouched
  });

  it('push done but its private record lost: a manual invalidation still withdraws what the remote holds', async () => {
    const { state, repo, fs, pub } = await published();
    rmSync(join(state, 'published/disclosed.json'));
    expect(await readDisclosure(fs)).toBeNull();
    expect((await pub('invalidate')).message).toMatch(/^invalidated/);
    withdrawn(repo);
  });

  it('revocation with no private record of a disclosure still records the invalidation (published state exists)', async () => {
    const { state, repo, pub, revoke } = await published();
    rmSync(join(state, 'published/disclosed.json'));
    await revoke(); // would not have been recorded when only disclosures were consulted
    expect((await pub('run')).message).toMatch(/^invalidated/);
    withdrawn(repo);
  });
});

describe('F46: a transient failure is not a revocation', () => {
  it('a failing API records no invalidation and leaves the public data alone', async () => {
    const { state, repo, fs } = await published();
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const code = await main(['sync', '--state-dir', state], ENV, {
      transport: async () => ({ status: 503, headers: {}, data: {} }),
      now: () => NOW + 60_000,
    });
    expect(code).not.toBe(0);
    expect(await readInvalidation(fs)).toBeNull();
    expect(existsSync(join(repo, 'data/approved.json'))).toBe(true);
  });
});

describe('F46: producer × consumer', () => {
  it('what the producer publishes after a withdrawal makes the dashboard probe block, not show stale data', async () => {
    const { repo, pub } = await published();
    const ok = { ...status(repo) };
    const serve = (body: unknown): typeof fetch =>
      (async () => new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
    const signal = new AbortController().signal;
    expect((await readStatus('x', serve(ok), signal)).kind).toBe('valid');
    await pub('invalidate');
    expect((await readStatus('x', serve(status(repo)), signal)).kind).toBe('invalidated');
    // the data file is gone: a revoked/removed resource is "absent" or "permanent", never "ok"
    const gone = (async () => new Response('', { status: 404 })) as typeof fetch;
    expect((await readStatus('x', gone, signal)).kind).toBe('absent');
  });
});
