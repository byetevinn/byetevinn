import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { commit, detail } from '../../apps/collector/tests/helpers/fake-github.js';
import { cliWorld, KEY, NOW, stateDir, world } from './helpers/live-harness.js';
import { runJob, type JobResult } from './helpers/workflow-sim.js';

vi.setConfig({ testTimeout: 120_000 });
const root = mkdtempSync(join(tmpdir(), 'wf-cycles-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const TEMPLATE = join(import.meta.dirname, '../../ops/workflows/collect-publish.yml');
const git = (cwd: string, ...a: string[]): string =>
  execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const ID = ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t'];

/** Eight commits: enough work that a tiny request budget cannot finish in one cycle. */
function bigWorld() {
  const w = world();
  const first = w.repos[0]!.commits;
  w.repos[0]!.commits = [
    ...first,
    ...Array.from({ length: 8 }, (_, i) =>
      commit(`c${i}`, { date: `2026-03-0${i + 1}T15:00:00Z` }),
    ),
  ] as never;
  Object.assign(
    w.repos[0]!.details,
    ...Array.from({ length: 8 }, (_, i) => ({ [`c${i}`]: detail([['src/a.ts', 10, 1]]) })),
  );
  return w;
}

async function setup() {
  const dir = mkdtempSync(join(root, 'case-'));
  const stateRemote = join(dir, 'private', 'state.git');
  const publicRemote = join(dir, 'pub', 'byetevinn', 'byetevinn');
  for (const r of [stateRemote, publicRemote]) {
    mkdirSync(r, { recursive: true });
    git(r, 'init', '--quiet', '--bare', '-b', r === publicRemote ? 'generated' : 'main');
  }
  // maintainer bootstrap (explicit, as in the runbook): initial state with the first snapshot
  const boot = stateDir();
  expect([0, 2]).toContain(
    await cliWorld(world(), NOW, boot, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY }),
  );
  git(boot, 'init', '--quiet', '-b', 'main');
  git(boot, ...ID, 'add', '-A', '--', '.', ':(exclude)lock');
  git(boot, ...ID, 'commit', '--quiet', '-m', 'bootstrap');
  git(boot, 'push', '--quiet', stateRemote, 'main');
  const seed = mkdtempSync(join(dir, 'seed-'));
  git(seed, 'init', '--quiet', '-b', 'generated');
  writeFileSync(join(seed, 'README'), 'x');
  git(seed, ...ID, 'add', '.');
  git(seed, ...ID, 'commit', '--quiet', '-m', 'init');
  git(seed, 'push', '--quiet', publicRemote, 'generated');
  const worldFile = join(dir, 'world.json');
  writeFileSync(worldFile, JSON.stringify(bigWorld()));
  return { dir, stateRemote, publicRemote, worldFile };
}
type Env = Awaited<ReturnType<typeof setup>>;

let clock = NOW;
const cycle = (
  e: Env,
  inputs: Record<string, unknown>,
  shim: Record<string, string> = {},
): JobResult =>
  runJob({
    template: TEMPLATE,
    root: e.dir,
    stateRemote: e.stateRemote,
    publicRemote: e.publicRemote,
    event: {
      name: 'workflow_dispatch',
      inputs: { mode: 'sync', dry_run: false, budget: 500, from_date: '', ...inputs },
    },
    shimEnv: {
      SIM_WORLD: e.worldFile,
      SIM_NOW: String((clock += 60_000)),
      SIM_SEAL_KEY: KEY,
      ...shim,
    },
  });

const step = (r: JobResult, name: RegExp) => r.steps.find((s) => name.test(s.name));
const publicHead = (e: Env) => git(e.publicRemote, 'rev-parse', 'generated');
const publicFile = (e: Env, p: string): string | null => {
  try {
    return git(e.publicRemote, 'show', `generated:${p}`);
  } catch {
    return null;
  }
};
describe('F43: template semantics (executed, not pattern-matched)', () => {
  it('runs only when automation is enabled; a dry run persists and publishes nothing', async () => {
    const e = await setup();
    const off = runJob({
      template: TEMPLATE,
      root: e.dir,
      stateRemote: e.stateRemote,
      publicRemote: e.publicRemote,
      event: { name: 'schedule', schedule: '2-57/5 * * * *' },
      vars: { BYETEVINN_AUTOMATION_ENABLED: 'false' },
      shimEnv: {},
    });
    expect(off.ran).toBe(false);
    const before = publicHead(e);
    const r = cycle(e, { dry_run: true });
    expect(r.ok).toBe(true);
    expect(step(r, /Persistir estado/)?.outcome).toBe('skipped');
    expect(step(r, /Registrar inten/)?.outcome).toBe('skipped');
    expect(publicHead(e)).toBe(before);
  });
});

const eventIds = (e: Env): string[] => {
  const co = mkdtempSync(join(e.dir, 'ids-'));
  git(co, 'clone', '--quiet', e.stateRemote, '.');
  return partitionIds(join(co, 'events'));
};
function partitionIds(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((x) =>
      x.isDirectory()
        ? partitionIds(join(dir, x.name))
        : (JSON.parse(readFileSync(join(dir, x.name), 'utf8')).events as Array<{ id: string }>).map(
            (v) => v.id,
          ),
    )
    .sort();
}
const status = (e: Env) => JSON.parse(publicFile(e, 'data/status.json') ?? 'null');

describe('F43: partial cycles resume from checkpoints and finish without duplicates', () => {
  it('budget exhausted twice (exit 2: state persisted, a warning, partial status, never "ok"), then a full cycle', async () => {
    const e = await setup();
    for (const budget of [4, 6]) {
      const r = cycle(e, { budget });
      expect(r.outputs['collect']!['code']).toBe('2');
      expect(step(r, /Persistir estado/)?.outcome).toBe('success');
      expect(step(r, /Resultado real/)?.output).toContain('::warning::coleta parcial');
      expect(r.ok).toBe(true);
      expect(status(e).status).toBe('partial'); // honest: the partial snapshot is labelled as such
    }
    expect(cycle(e, { budget: 500 }).ok).toBe(true);
    const ids = eventIds(e);
    expect(new Set(ids).size).toBe(ids.length); // nothing duplicated across the interrupted cycles
    // identical to ONE uninterrupted run of the same world
    const fresh = stateDir();
    expect([0, 2]).toContain(
      await cliWorld(bigWorld(), NOW, fresh, { GITHUB_TOKEN: 't', BYETEVINN_SEAL_KEY: KEY }),
    );
    const ref = partitionIds(join(fresh, 'events'));
    expect(ids).toEqual(ref);
  });
});

describe('F43: failures are never masked', () => {
  it('a failed private-state push blocks publication, fails the job, and the next cycle recovers', async () => {
    const e = await setup();
    const hook = join(e.stateRemote, 'hooks/pre-receive');
    writeFileSync(hook, '#!/bin/sh\necho denied >&2\nexit 1\n');
    chmodSync(hook, 0o755);
    const before = publicHead(e);
    const r = cycle(e, { budget: 500 });
    expect(step(r, /Persistir estado/)?.outcome).toBe('failure');
    for (const n of [
      /Preparar branch/,
      /Registrar inten/,
      /Publicar snapshot/,
      /Persistir divulga/,
    ])
      expect(step(r, n)?.outcome).toBe('skipped');
    expect(r.ok).toBe(false);
    expect(publicHead(e)).toBe(before); // nothing public came from state that was not persisted
    rmSync(hook);
    const next = cycle(e, { budget: 500 });
    expect(next.ok).toBe(true);
    expect(publicHead(e)).not.toBe(before);
  });

  it('a collector crash (exit 1) fails the job with its real code and never publishes', async () => {
    const e = await setup();
    const before = publicHead(e);
    const r = cycle(e, { budget: 500 }, { SIM_CRASH: '1' });
    const code = r.outputs['collect']!['code']!;
    expect(['0', '2', '3']).not.toContain(code); // a real failure, not a partial run or a block
    expect(r.ok).toBe(false);
    expect(step(r, /Resultado real/)?.output).toContain(`código ${code}`);
    for (const n of [/Preparar branch/, /Registrar inten/, /Publicar snapshot/])
      expect(step(r, n)?.outcome).toBe('skipped');
    expect(publicHead(e)).toBe(before);
  });

  it('rejected credentials (exit 3) fail the job and never claim a fresh success', async () => {
    const e = await setup();
    expect(cycle(e, { budget: 500 }).ok).toBe(true);
    const synced = status(e).lastFullSyncAt;
    const r = cycle(e, { budget: 500 }, { SIM_FATAL: '1' });
    expect(r.outputs['collect']!['code']).toBe('3');
    expect(r.ok).toBe(false);
    expect(status(e).lastFullSyncAt).toBe(synced); // no fresh success is claimed for a blocked run
    expect(publicFile(e, 'data/approved.json')).not.toBeNull(); // blocked is not a revocation
  });

  it('exit 3 after a revocation still withdraws what was public, and the job stays red', async () => {
    const e = await setup();
    expect(cycle(e, { budget: 500 }).ok).toBe(true); // something is public
    expect(publicFile(e, 'data/approved.json')).not.toBeNull();
    const co = mkdtempSync(join(e.dir, 'revoke-'));
    git(co, 'clone', '--quiet', e.stateRemote, '.');
    const f = join(co, 'authorization.json');
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, 'utf8')), authorized: false }));
    git(co, ...ID, 'commit', '--quiet', '-am', 'revoke');
    git(co, 'push', '--quiet', 'origin', 'main');
    const r = cycle(e, { budget: 500 });
    expect(r.outputs['collect']!['code']).toBe('3');
    expect(step(r, /Publicar snapshot/)?.outcome).toBe('success');
    expect(r.outputs['publish']!['code']).toBe('0');
    expect(r.ok).toBe(false); // the blocked run is reported, not hidden by the withdrawal
    expect(publicFile(e, 'data/approved.json')).toBeNull();
    expect(status(e)).toMatchObject({ invalidated: true });
  });
});
