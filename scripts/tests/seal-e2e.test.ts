import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../apps/collector/src/cli/cli.js';
import { cli, KEY, pinOf, publicRepo, root, stateDir } from './helpers/live-harness.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

describe('F42: seal key from the CLI to the publisher', () => {
  it('real run is blocked without the key, and with a short key, without echoing it', async () => {
    const out: string[] = [];
    const s = stateDir();
    expect(await cli(s, { GITHUB_TOKEN: 't' })).toBe(3);
    vi.restoreAllMocks();
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
    const short = 'secret-short';
    const code = await main(['sync', '--state-dir', s, '--bootstrap'], {
      GITHUB_TOKEN: 't',
      BYETEVINN_SEAL_KEY: short,
    });
    expect(code).toBe(3);
    expect(out.join('\n')).toContain('seal-key-invalid');
    expect(out.join('\n')).not.toContain(short);
    expect(existsSync(join(s, 'published/seal.json'))).toBe(false);
  });

  it('collect -> gate -> seal -> persistence -> publisher -> temporary Git', async () => {
    const s = stateDir();
    const env = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
    expect([0, 2]).toContain(await cli(s, env));
    const seal = readFileSync(join(s, 'published/seal.json'), 'utf8');
    expect(seal).not.toContain(KEY);

    const repo = publicRepo();
    const pub = {
      ...env,
      BYETEVINN_PUBLISH_ENABLED: '1',
      BYETEVINN_STATE_SERIALIZED: '1',
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
    };
    const run = async () =>
      (await runPublish(parsePublishArgs(['run', '--state', s, '--repo', repo]), pub)).message;
    expect(await run()).toMatch(/published/);
    expect(existsSync(join(repo, 'data/manifest.json'))).toBe(true);
    expect(await run()).toMatch(/unchanged/);
    // the wrong key can neither publish nor validate
    await expect(
      runPublish(parsePublishArgs(['validate', '--state', s]), {
        BYETEVINN_SEAL_KEY: 'z'.repeat(40),
      }),
    ).rejects.toThrow();
  });

  it('a key rotation on an unchanged snapshot re-seals it for the new key', async () => {
    const s = stateDir();
    await cli(s, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY });
    const NEW = 'n'.repeat(40);
    await cli(s, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: NEW });
    expect(
      (await runPublish(parsePublishArgs(['validate', '--state', s]), { BYETEVINN_SEAL_KEY: NEW }))
        .message,
    ).toMatch(/bundle ok/);
    await expect(
      runPublish(parsePublishArgs(['validate', '--state', s]), { BYETEVINN_SEAL_KEY: KEY }),
    ).rejects.toThrow();
  });
});
