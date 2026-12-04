import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createNodeFs } from '@byetevinn/storage';
import {
  confirmDisclosure,
  effectivePrevious,
  MAYBE_DIR,
  PENDING,
  readDisclosure,
  readPending,
} from '../../apps/collector/src/publication/disclosure.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';
import { cli, cliAt, git, KEY, pinOf, publicRepo, root, stateDir } from './helpers/live-harness.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ENV = { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY };
const DAY = 86_400_000;

async function ready() {
  const state = stateDir();
  expect([0, 2]).toContain(await cli(state, ENV));
  const repo = publicRepo();
  const fs = createNodeFs(state);
  const pub = (cmd: string, extra: string[] = [], env: Record<string, string> = {}) =>
    runPublish(parsePublishArgs([cmd, '--state', state, '--repo', repo, ...extra]), {
      BYETEVINN_SEAL_KEY: KEY,
      BYETEVINN_PUBLISH_ENABLED: '1',
      BYETEVINN_STATE_SERIALIZED: '1',
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
      ...env,
    });
  return { state, repo, fs, pub };
}
const headOf = (repo: string) => git(repo, 'rev-parse', 'HEAD');

describe('F45: the durable intent is bound to the bundle that is pushed', () => {
  it('intent A + approved B: push is refused, nothing leaves, B is re-planned and A is kept as potentially public', async () => {
    const { state, repo, fs, pub } = await ready();
    expect((await pub('run', ['--phase', 'begin'])).message).toBe('pending');
    const a = await readPending(fs);
    const before = headOf(repo);
    // a later sync approves a different snapshot while intent A is still pending
    expect([0, 2]).toContain(await cliAt(Date.now() + DAY, state, ENV));
    await expect(pub('run', ['--phase', 'push'])).rejects.toThrow(/intent-mismatch/);
    expect(headOf(repo)).toBe(before); // nothing was pushed
    expect(await readDisclosure(fs)).toBeNull(); // nothing was recorded
    expect((await readPending(fs))?.record.manifestSha256).toBe(a?.record.manifestSha256);

    expect((await pub('run', ['--phase', 'begin'])).message).toBe('pending');
    const b = await readPending(fs);
    expect(b?.record.manifestSha256).not.toBe(a?.record.manifestSha256);
    expect(await fs.list(MAYBE_DIR)).toEqual([`${a?.record.manifestSha256}.json`]); // A is not forgotten
    expect((await pub('run', ['--phase', 'push'])).message).toMatch(/^published/);
    expect((await readDisclosure(fs))?.record.manifestSha256).toBe(b?.record.manifestSha256);
    expect(await fs.list(MAYBE_DIR)).toEqual([]); // superseded by a verified newer disclosure
  });

  it.each([
    ['authorizationHash', 'f'.repeat(64)],
    ['methodologyVersion', 'other-method'],
    ['snapshotSha256', 'e'.repeat(64)],
    ['manifestSha256', 'd'.repeat(64)],
    ['sequence', 99],
  ])('a tampered %s in the intent blocks the push', async (field, value) => {
    const { repo, fs, pub } = await ready();
    await pub('run', ['--phase', 'begin']);
    const entry = JSON.parse((await fs.read(PENDING))!);
    entry.record[field] = value;
    await fs.writeAtomic(PENDING, JSON.stringify(entry));
    const before = headOf(repo);
    await expect(pub('run', ['--phase', 'push'])).rejects.toThrow(/intent-mismatch/);
    expect(headOf(repo)).toBe(before);
  });

  it('confirming a disclosure for different content is refused', async () => {
    const { fs, pub } = await ready();
    await pub('run', ['--phase', 'begin']);
    await expect(
      confirmDisclosure(fs, 'a'.repeat(40), new Date().toISOString(), 'c'.repeat(64)),
    ).rejects.toThrow(/intent-mismatch/);
    expect(await readDisclosure(fs)).toBeNull();
  });

  it('the gate reference is deterministic and never loses an unconfirmed newer intent', async () => {
    const { fs, pub } = await ready();
    await pub('run', ['--phase', 'begin']);
    const pending = await readPending(fs);
    // an archived, unconfirmed intent with the SAME generation time and a lower sequence
    const archived = JSON.parse((await fs.read(PENDING))!);
    archived.record.sequence = Math.max(1, (pending?.record.sequence ?? 1) - 1);
    archived.record.manifestSha256 = 'a'.repeat(64);
    await fs.writeAtomic(`${MAYBE_DIR}/${'a'.repeat(64)}.json`, JSON.stringify(archived));
    const first = await effectivePrevious(fs);
    for (let i = 0; i < 5; i++) expect(await effectivePrevious(fs)).toEqual(first);
    expect(first?.record.manifestSha256).toBe(pending?.record.manifestSha256);
  });

  it('aborts --phase push (stale-base) if a conflict changes the bundle so it no longer matches the persisted intent', async () => {
    const { fs, repo, pub } = await ready();
    await pub('run', ['--phase', 'begin']);
    const pendingBefore = await fs.read(PENDING);
    const bare = git(repo, 'remote', 'get-url', 'origin');
    const seed = mkdtempSync(join(tmpdir(), 'byetevinn-seed-'));
    git(seed, 'clone', '--quiet', '--branch', 'generated', bare, '.');
    mkdirSync(join(seed, 'data'), { recursive: true });
    writeFileSync(
      join(seed, 'data/status.json'),
      JSON.stringify({
        schemaVersion: '1.0.0',
        state: 'ok',
        snapshotSha256: 'b'.repeat(64),
        methodologyVersion: 'm1',
        lastAttemptAt: '2026-02-05T00:00:00Z',
        lastPartialSyncAt: null,
        lastFullSyncAt: '2026-02-05T00:00:00Z',
        lastChangeAt: null,
        lastFullReconcileAt: null,
        invalidated: false,
      }),
    );
    git(seed, 'add', '-A');
    git(seed, '-c', 'user.name=t', '-c', 'user.email=t@e.test', 'commit', '-q', '-m', 'concurrent');
    git(seed, 'push', '-q', 'origin', 'generated');
    const r = await pub('run', ['--phase', 'push']);
    expect(r).toMatchObject({ code: 5 });
    // Local pending intent was NOT silently overwritten without remote persistence
    expect(await fs.read(PENDING)).toBe(pendingBefore);
    rmSync(seed, { recursive: true, force: true });
  });

  it('effectivePrevious preserves periods from compatible disclosed/archived entries absent in the latest pending', async () => {
    const { fs, pub } = await ready();
    await pub('run', ['--phase', 'begin']);
    const pending = JSON.parse((await fs.read(PENDING))!);
    const older = structuredClone(pending);
    older.record.sequence = Math.max(1, pending.record.sequence - 1);
    older.record.manifestSha256 = 'c'.repeat(64);
    pending.dataset.generatedAt = new Date(
      Date.parse(pending.dataset.generatedAt) + 1000,
    ).toISOString();
    const monthPeriod = pending.dataset.periods.find(
      (p: { period: { granularity: string } }) => p.period.granularity === 'month',
    );
    expect(monthPeriod).toBeDefined();
    pending.dataset.periods = pending.dataset.periods.filter(
      (p: { period: { granularity: string; month?: string } }) =>
        !(p.period.granularity === 'month' && p.period.month === monthPeriod.period.month),
    );
    await fs.writeAtomic(PENDING, JSON.stringify(pending));
    await fs.writeAtomic(`${MAYBE_DIR}/${'c'.repeat(64)}.json`, JSON.stringify(older));
    const eff = await effectivePrevious(fs);
    const kept = eff?.dataset.periods.find(
      (p) => p.period.granularity === 'month' && p.period.month === monthPeriod.period.month,
    );
    expect(kept).toBeDefined();
  });
});

describe('F45: destination and working copy boundaries', () => {
  it('requires the pinned public repository and the generated branch for a real run', async () => {
    const { repo, pub } = await ready();
    const before = headOf(repo);
    await expect(pub('run', [], { BYETEVINN_PUBLIC_REPO: '' })).rejects.toThrow(
      /BYETEVINN_PUBLIC_REPO/,
    );
    await expect(pub('run', [], { BYETEVINN_PUBLIC_REPO: 'someone/else' })).rejects.toThrow(
      /not the authorized public repository/,
    );
    await expect(pub('run', ['--branch', 'staging'])).rejects.toThrow(
      /authorized publication branch/,
    );
    await expect(pub('run', ['--branch', 'main'])).rejects.toThrow(/protected/);
    expect(headOf(repo)).toBe(before);
  });

  it('refuses to run over uncommitted edits of tracked files and leaves them untouched', async () => {
    const { repo, pub } = await ready();
    writeFileSync(join(repo, 'README'), 'someone is editing this');
    await expect(pub('run')).rejects.toThrow(/local changes/);
    expect(readFileSync(join(repo, 'README'), 'utf8')).toBe('someone is editing this');
  });
});
