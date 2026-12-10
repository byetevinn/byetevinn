import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCli, UsageError } from '../args.js';
import { main } from '../cli.js';

let dir = '';
afterEach(async () => {
  vi.restoreAllMocks();
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = '';
});
const quiet = () => {
  const out: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void out.push(a.join(' ')));
  return out;
};

describe('argument validation', () => {
  it('accepts valid invocations', () => {
    expect(parseCli(['sync', '--dry-run', '--fixtures']).dryRun).toBe(true);
    expect(parseCli(['backfill', '--from', '2025-01-01', '--to', '2025-02-01']).from).toBe(
      '2025-01-01',
    );
    expect(parseCli(['reconcile', '--days', '7']).days).toBe(7);
  });
  it('rejects invalid ones', () => {
    for (const argv of [
      [],
      ['nope'],
      ['sync', 'extra'],
      ['sync', '--bogus'],
      ['backfill'],
      ['backfill', '--from', '2025-13-40'],
      ['backfill', '--from', '2025-02-01', '--to', '2025-01-01'],
      ['sync', '--budget', '0'],
      ['reconcile', '--days', 'x'],
    ])
      expect(() => parseCli(argv), argv.join(' ')).toThrow(UsageError);
  });
});

describe('cli', () => {
  it('prints help and returns usage errors with code 64', async () => {
    const out = quiet();
    expect(await main(['--help'], {})).toBe(0);
    expect(await main(['bogus'], {})).toBe(64);
    expect(out.join('\n')).toContain('Exit codes');
  });
  it('reports live mode as blocked without the maintainer authorization file', async () => {
    const out = quiet();
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-cli-'));
    expect(await main(['sync', '--state-dir', dir], {})).toBe(3);
    expect(out.join('\n')).toContain('BLOCKED');
  });
  it('dry-run leaves the state directory untouched; a real run writes state and the dataset', async () => {
    quiet();
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-cli-'));
    expect(await main(['sync', '--fixtures', '--dry-run', '--state-dir', dir], {})).toBe(0);
    expect(await readdir(dir)).toEqual([]);
    const out = join(dir, 'out', 'dataset.json');
    expect(
      await main(
        ['sync', '--fixtures', '--state-dir', join(dir, 'state'), '--out', out, '--json'],
        {},
      ),
    ).toBe(0);
    const dataset = JSON.parse(await readFile(out, 'utf8'));
    expect(dataset.synthetic).toBe(true);
    expect(dataset.schemaVersion).toBe('3.1.0');
  });
  it('flags partial runs with exit code 2', async () => {
    quiet();
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-cli-'));
    expect(await main(['sync', '--fixtures', '--budget', '1', '--state-dir', dir], {})).toBe(2);
  });
  it('blocks real persisting runs on adapters without atomicCrossKeyFencing unless BYETEVINN_STATE_SERIALIZED=1', async () => {
    const out = quiet();
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-cli-'));
    expect(await main(['sync', '--state-dir', dir], { BYETEVINN_SEAL_KEY: 'k'.repeat(32) })).toBe(
      3,
    );
    expect(out.join('\n')).toContain('fencing-requires-serialized-runner');
  });
});
