import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { budgetedTransport, createBudget, createGithubClient } from '@byetevinn/github-client';
import type { NormalizedEvent } from '@byetevinn/collection';
import { commitsCollector } from '../commits.js';
import { CODE_FILTER_REVISION, CODE_FILTER_VERSION } from '../filters.js';
import { createGitFallback, parseNumstatZ } from '../git-fallback.js';
import {
  commit,
  detail,
  fakeGithub,
  type FakeState,
} from '../../../../tests/helpers/fake-github.js';
import type { CollectRequest } from '../../types.js';

const who = { login: 'me', emails: [], excludedLogins: [] };
const retry = { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 };
const ctx = (s: FakeState) => ({
  who,
  methodologyVersion: 'm1',
  nameOf: (id: string) => s.repos.find((r) => `repo:${r.id}` === id)?.full,
});
const world = (details: Record<string, unknown>, extra: Partial<FakeState> = {}): FakeState => ({
  calls: [],
  repos: [{ id: 1, full: 'o/pub', commits: [commit('a1')], details }],
  ...extra,
});
const mk = (s: FakeState) => createGithubClient({ transport: fakeGithub(s), retry });
const req = (over: Partial<CollectRequest> = {}): CollectRequest => ({
  sourceId: 'repo:1',
  window: { from: '2026-02-01T00:00:00Z', to: '2026-03-10T15:00:00Z' },
  cursor: null,
  budget: createBudget(1000),
  ...over,
});
const many = (n: number): Array<[string, number, number]> =>
  Array.from({ length: n }, (_, i) => [`src/f${i}.ts`, 2, 1]);
const detailCalls = (s: FakeState) => s.calls.filter((c) => c.includes('/commits/a1')).length;

describe('F19: commit statistics', () => {
  it('reads every page of files and verifies both totals', async () => {
    const s = world({ a1: detail(many(250)) });
    const r = await commitsCollector(mk(s), ctx(s)).collect(req());
    expect(r.events[0]!.code).toMatchObject({
      rawAdded: 500,
      rawRemoved: 250,
      adjAdded: 500,
      adjRemoved: 250,
    });
    expect(detailCalls(s)).toBe(3);
    expect(r.gaps).toEqual([]);
  });
  it('detects truncation from DELETIONS alone, whatever the number of additions', async () => {
    const s = world({ a1: detail([['src/a.ts', 10, 1]], [10, 7]) }); // additions agree, deletions do not
    const r = await commitsCollector(mk(s), ctx(s)).collect(req());
    expect(r.events[0]!.code).toBeUndefined();
    expect(r.gaps.map((g) => g.reason)).toEqual(['diff-truncated']);
  });
  it('treats a missing file list as unavailable, never as zero', async () => {
    const s = world({ a1: { stats: { additions: 5, deletions: 5 } } });
    const r = await commitsCollector(mk(s), ctx(s)).collect(req());
    expect(r.events[0]!.code).toBeUndefined();
    expect(r.gaps.map((g) => g.reason)).toEqual(['diff-unavailable']);
  });
  it('rejects invalid numbers in statistics', async () => {
    const s = world({ a1: { stats: { additions: -1, deletions: 0 }, files: [] } });
    const r = await commitsCollector(mk(s), ctx(s)).collect(req());
    expect(r.events[0]!.code).toBeUndefined();
    expect(r.gaps).toHaveLength(1);
  });
  it('records adjusted lines per detected language and leaves unknown files unclassified', async () => {
    const s = world({
      a1: detail([
        ['a.ts', 5, 1],
        ['b.py', 2, 0],
        ['c.weird', 3, 3],
        ['pnpm-lock.yaml', 100, 100],
      ]),
    });
    const code = (await commitsCollector(mk(s), ctx(s)).collect(req())).events[0]!.code!;
    expect(code.languages).toEqual({ TypeScript: 6, Python: 2 });
    expect(code.unclassifiedLines).toBe(6);
    expect(code.filterVersion).toBe(CODE_FILTER_VERSION);
    expect(code.methodologyVersion).toBe('m1');
  });
});

describe('F20: cache of analysed commits', () => {
  const stored = (
    over: Partial<NonNullable<NormalizedEvent['code']>> = {},
    sourceId = 'repo:1',
  ): NormalizedEvent => ({
    id: 'commit.authored:global:a1',
    kind: 'commit.authored',
    occurredAt: '2026-03-05T15:00:00Z',
    updatedAt: '2026-03-05T15:00:00Z',
    sourceId,
    code: {
      rawAdded: 9,
      rawRemoved: 1,
      adjAdded: 9,
      adjRemoved: 1,
      filterVersion: CODE_FILTER_VERSION,
      filterRevision: CODE_FILTER_REVISION,
      methodologyVersion: 'm1',
      languages: { TypeScript: 10 },
      unclassifiedLines: 0,
      ...over,
    },
  });
  const known = (e: NormalizedEvent) => async () => new Map([[e.id, e]]);
  it('hit: reuses statistics and makes no detail request', async () => {
    const s = world({ a1: detail([['a.ts', 1, 1]]) });
    const r = await commitsCollector(mk(s), ctx(s)).collect(req({ known: known(stored()) }));
    expect(r.events[0]!.code!.rawAdded).toBe(9);
    expect(detailCalls(s)).toBe(0);
  });
  it.each([
    ['filter version changed', { filterVersion: 'old' }, 'repo:1'],
    ['methodology changed', { methodologyVersion: 'm0' }, 'repo:1'],
    ['different source', {}, 'repo:9'],
  ])('miss (%s): refetches and replaces', async (_n, over, source) => {
    const s = world({ a1: detail([['a.ts', 1, 1]]) });
    const r = await commitsCollector(mk(s), ctx(s)).collect(
      req({ known: known(stored(over, source)) }),
    );
    expect(r.events[0]!.code!.rawAdded).toBe(1);
    expect(detailCalls(s)).toBe(1);
  });
  it('never reuses an event that has no statistics (incomplete is not integral)', async () => {
    const s = world({ a1: detail([['a.ts', 1, 1]]) });
    const bare = { ...stored(), code: undefined } as NormalizedEvent;
    const r = await commitsCollector(mk(s), ctx(s)).collect(req({ known: known(bare) }));
    expect(r.events[0]!.code!.rawAdded).toBe(1);
  });
});

describe('F20: budget enforced at the transport', () => {
  it('stops with an advancing cursor and a gap, never exceeding the limit', async () => {
    const s = world({ a1: detail(many(250)) });
    const budget = createBudget({ rest: 3, graphql: 0 }); // list + 2 of the 3 detail pages
    const client = createGithubClient({
      transport: budgetedTransport(fakeGithub(s), budget),
      retry,
    });
    const r = await commitsCollector(client, ctx(s)).collect(req({ budget }));
    expect(s.calls.length).toBe(3);
    expect(r.cursor).toBeNull(); // single commit on page 1: persisted with gap and advanced past it
    expect(r.pausedByBudget).toBe(true);
    expect(r.gaps.map((g) => g.reason)).toContain('code-stats-budget');
    expect(r.events[0]!.code).toBeUndefined();
  });
});

describe('F19: authorized Git fallback', () => {
  const dirs: string[] = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const git = (cwd: string, ...a: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...a],
      { cwd, encoding: 'utf8' },
    ).trim();
  function repo(): { dir: string; sha: string } {
    const dir = mkdtempSync(join(tmpdir(), 'byetevinn-git-'));
    dirs.push(dir);
    git(dir, 'init', '-q');
    mkdirSync(join(dir, 'src'));
    writeFileSync(
      join(dir, 'src/old.ts'),
      Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') + '\n',
    );
    writeFileSync(
      join(dir, 'gone.ts'),
      Array.from({ length: 30 }, (_, i) => `removed line ${i}`).join('\n') + '\n',
    );
    writeFileSync(join(dir, 'pnpm-lock.yaml'), 'x\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'one');
    git(dir, 'mv', 'src/old.ts', 'src/renamed.ts');
    writeFileSync(
      join(dir, 'src/renamed.ts'),
      Array.from({ length: 10 }, (_, i) => `line ${i}`).join('\n') + '\nextra\n',
    );
    git(dir, 'rm', '-q', 'gone.ts');
    writeFileSync(join(dir, 'bin.dat'), Buffer.from([0, 1, 2, 3, 0, 255]));
    writeFileSync(
      join(dir, 'new.py'),
      Array.from({ length: 20 }, (_, i) => `print(${i * 7919})`).join('\n') + '\n',
    );
    writeFileSync(join(dir, 'pnpm-lock.yaml'), 'x\ny\nz\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'two');
    return { dir, sha: git(dir, 'rev-parse', 'HEAD') };
  }
  it('computes per-file stats for renames, removals, binaries and ignores nothing silently', async () => {
    const { dir, sha } = repo();
    const fb = createGitFallback({ repoPath: () => dir });
    const files = (await fb.stats('repo:1', sha))!;
    const by = Object.fromEntries(files.map((f) => [f.filename, [f.additions, f.deletions]]));
    expect(by['src/renamed.ts']).toEqual([1, 0]); // rename counted by its changes only
    expect(by['gone.ts']).toEqual([0, 30]);
    expect(by['bin.dat']).toEqual([0, 0]); // binary: no lines
    expect(by['new.py']).toEqual([20, 0]);
    expect(by['pnpm-lock.yaml']).toEqual([2, 0]);
  });
  it('is refused for unauthorized sources, bad ids, relative or missing paths, and never throws', async () => {
    const { dir, sha } = repo();
    const fb = createGitFallback({
      repoPath: (id) =>
        id === 'repo:1'
          ? dir
          : id === 'rel'
            ? 'relative/path'
            : id === 'gone'
              ? '/nonexistent/x'
              : undefined,
    });
    expect(await fb.stats('repo:2', sha)).toBeNull();
    expect(await fb.stats('repo:1', '--output=/tmp/x')).toBeNull();
    expect(await fb.stats('repo:1', sha.slice(0, 10))).toBeNull();
    expect(await fb.stats('rel', sha)).toBeNull();
    expect(await fb.stats('gone', sha)).toBeNull();
    expect(await fb.stats('repo:1', 'a'.repeat(40))).toBeNull(); // unknown object
    expect(
      await createGitFallback({ repoPath: () => dir, gitBinary: 'definitely-not-git' }).stats(
        'repo:1',
        sha,
      ),
    ).toBeNull();
  });
  it('parses numstat -z including renames and rejects malformed output', () => {
    expect(parseNumstatZ('1\t2\ta.ts\0-\t-\tb.bin\0')).toEqual([
      { filename: 'a.ts', additions: 1, deletions: 2 },
      { filename: 'b.bin', additions: 0, deletions: 0 },
    ]);
    expect(parseNumstatZ('3\t1\t\0old.ts\0new.ts\0')).toEqual([
      { filename: 'new.ts', additions: 3, deletions: 1 },
    ]);
    expect(parseNumstatZ('garbage')).toBeNull();
    expect(parseNumstatZ('1\t2')).toBeNull();
  });
  it('replaces a truncated API diff when it agrees with the API totals, and refuses on disagreement', async () => {
    const { dir, sha } = repo();
    const fb = createGitFallback({ repoPath: () => dir });
    const total = (await fb.stats('repo:1', sha))!.reduce(
      (a, f) => ({ a: a.a + f.additions, d: a.d + f.deletions }),
      { a: 0, d: 0 },
    );
    const run = async (totals: [number, number]) => {
      const s: FakeState = {
        calls: [],
        repos: [
          {
            id: 1,
            full: 'o/pub',
            commits: [commit(sha)],
            details: { [sha]: detail([['src/x.ts', 1, 1]], totals) },
          },
        ],
      };
      return commitsCollector(mk(s), ctx(s), { gitFallback: fb }).collect(req());
    };
    const ok = await run([total.a, total.d]);
    expect(ok.events[0]!.code).toMatchObject({ rawAdded: total.a, rawRemoved: total.d });
    expect(ok.gaps).toEqual([]);
    const bad = await run([total.a + 1, total.d]);
    expect(bad.events[0]!.code).toBeUndefined();
    expect(bad.gaps.map((g) => g.reason)).toEqual(['diff-mismatch']);
  });
  it('without a fallback the commit stays explicitly incomplete', async () => {
    const s = world({ a1: detail([['a.ts', 1, 1]], [9, 9]) });
    const r = await commitsCollector(mk(s), ctx(s)).collect(req());
    expect(r.gaps.map((g) => g.reason)).toEqual(['diff-truncated']);
  });
});

describe('#12: branch policy', () => {
  it('reads authorized extra branches after the default one, with a resumable cursor', async () => {
    const s = world({ a1: detail([['a.ts', 1, 1]]) });
    const c = commitsCollector(mk(s), ctx(s), { branches: ['release'] });
    const first = await c.collect(req());
    expect(first.cursor).toBe('1:1');
    const second = await c.collect(req({ cursor: first.cursor }));
    expect(second.cursor).toBeNull();
    expect(s.calls.filter((x) => x === 'GET /repos/o/pub/commits').length).toBe(2);
  });

  it('treats HTTP 409 (empty Git repository) as 0 commits with no gaps', async () => {
    const client = createGithubClient({
      transport: async () => ({
        status: 409,
        headers: {},
        data: { message: 'Git Repository is empty.' },
      }),
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    });
    const r = await commitsCollector(client, ctx(world({}))).collect(req());
    expect(r).toEqual({ events: [], remove: [], cursor: null, gaps: [] });
  });
});
