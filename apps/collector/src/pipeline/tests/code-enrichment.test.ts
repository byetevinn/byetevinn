import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import { createMemoryFs, openStore, StateError } from '@byetevinn/storage';
import {
  CODE_FILTER_REVISION,
  CODE_FILTER_VERSION,
  codeStats,
  isExcluded,
  verifyCodeStatsInvariants,
} from '../../collectors/github/filters.js';
import { QUEUE_PATH } from '../code-enrichment-queue.js';
import { createGitFallback } from '../../collectors/github/git-fallback.js';
import { createBudget } from '../../collectors/types.js';
import { enrichStoredCommitCodeStats } from '../code-enrichment.js';

const tmpDirs: string[] = [];
afterEach(() => {
  while (tmpDirs.length > 0) rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function mkTempGitRepo(): { repoDir: string; shaSingle: string; shaLocalOnly: string } {
  const base = mkdtempSync(join(tmpdir(), 'byetevinn-cf2-'));
  tmpDirs.push(base);
  const remoteDir = join(base, 'remote.git');
  const repoDir = join(base, 'local');
  execFileSync('git', ['init', '--bare', remoteDir]);
  execFileSync('git', ['clone', remoteDir, repoDir]);
  execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'me@example.test']);
  execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Me']);

  mkdirSync(join(repoDir, 'src'), { recursive: true });
  mkdirSync(join(repoDir, 'db/migrate'), { recursive: true });
  writeFileSync(join(repoDir, 'src/app.ts'), 'export const a = 1;\nexport const b = 2;\n');
  writeFileSync(join(repoDir, 'db/migrate/001.sql'), 'CREATE TABLE t(id INT);\n');
  writeFileSync(join(repoDir, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  writeFileSync(join(repoDir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));
  execFileSync('git', ['-C', repoDir, 'add', '.']);
  execFileSync('git', ['-C', repoDir, 'commit', '-m', 'init']);
  execFileSync('git', ['-C', repoDir, 'push', '-u', 'origin', 'HEAD']);
  const shaSingle = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();

  // Unpushed local commit (must be rejected when requireRemotePresence is true)
  writeFileSync(join(repoDir, 'src/local-only.ts'), 'export const local = true;\n');
  execFileSync('git', ['-C', repoDir, 'add', '.']);
  execFileSync('git', ['-C', repoDir, 'commit', '-m', 'local-only']);
  const shaLocalOnly = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();

  return { repoDir, shaSingle, shaLocalOnly };
}

function mkCommitEvent(sha: string, opts: Partial<NormalizedEvent> = {}): NormalizedEvent {
  return {
    id: `commit.authored:global:${sha}`,
    kind: 'commit.authored',
    occurredAt: '2026-06-15T12:00:00Z',
    sourceId: 'account:me',
    sourceClass: 'own-personal',
    sourceRef: 'own:1234',
    updatedAt: '2026-06-15T12:00:00Z',
    ...opts,
  };
}

describe('cf2 filters, remote-verified git fallback & durable code enrichment (#246)', () => {
  it('excludes manual migrations, db files, dumps, lockfiles, build, vendor and checks invariants', () => {
    expect(isExcluded('db/migrate/20260101_init.sql').excluded).toBe(true);
    expect(isExcluded('alembic/versions/001_init.py').excluded).toBe(true);
    expect(isExcluded('data/state.sqlite').excluded).toBe(true);
    expect(isExcluded('uv.lock').excluded).toBe(true);
    expect(isExcluded('dist/index.js.map').excluded).toBe(true);

    const s = codeStats([
      { filename: 'src/app.ts', additions: 10, deletions: 3 },
      { filename: 'db/migrate/001.sql', additions: 20, deletions: 0 },
      { filename: 'unknown.xyz', additions: 4, deletions: 1 },
      { filename: 'logo.png', additions: 0, deletions: 0 },
    ]);
    expect(s.rawAdded).toBe(34);
    expect(s.rawRemoved).toBe(4);
    expect(s.adjAdded).toBe(14);
    expect(s.adjRemoved).toBe(4);
    expect(s.languages).toEqual({ TypeScript: 13 });
    expect(s.unclassifiedLines).toBe(5);
    expect(verifyCodeStatsInvariants(s)).toBe(true);
  });

  it('reuses verified remote-present local Git diffs, rejects unpushed local commits, and upgrades cf1 -> cf2', async () => {
    const { repoDir, shaSingle, shaLocalOnly } = mkTempGitRepo();
    const shaApi = 'd'.repeat(40);
    const shaMerge = 'e'.repeat(40);
    const shaThirdParty = 'f'.repeat(40);

    const fs = createMemoryFs();
    const store = await openStore(fs, { methodologyVersion: 'v1', owner: 'me' });
    await store.commit({
      events: [
        mkCommitEvent(shaSingle, {
          sourceId: 'repo:1',
          sourceClass: undefined,
          sourceRef: undefined,
          code: { rawAdded: 4, rawRemoved: 0, adjAdded: 4, adjRemoved: 0, filterVersion: 'cf1' },
        }),
        mkCommitEvent(shaLocalOnly),
        mkCommitEvent(shaApi),
        mkCommitEvent(shaMerge),
        mkCommitEvent(shaThirdParty, { sourceClass: 'third-party', sourceRef: undefined }),
      ],
    });

    const fb = createGitFallback({
      repoPath: (key) => (key === 'repo:1' || key === 'own:1234' ? repoDir : undefined),
      requireRemotePresence: true,
    });

    // Ensure local-only commit is NOT resolved by git fallback when requireRemotePresence is true
    expect(await fb.stats('own:1234', shaLocalOnly)).toBeNull();

    let apiHits = 0;
    const client = {
      async rest(path: string) {
        apiHits++;
        if (path.endsWith(`/${shaApi}`)) {
          return {
            data: {
              parents: [{ sha: '1'.repeat(40) }],
              stats: { additions: 15, deletions: 2 },
              files: [
                { filename: 'src/index.ts', additions: 5, deletions: 2 },
                { filename: 'pnpm-lock.yaml', additions: 10, deletions: 0 },
              ],
            },
          };
        }
        if (path.endsWith(`/${shaMerge}`)) {
          return {
            data: {
              parents: [{ sha: '1'.repeat(40) }, { sha: '2'.repeat(40) }],
              stats: { additions: 50, deletions: 10 },
              files: [{ filename: 'src/index.ts', additions: 50, deletions: 10 }],
            },
          };
        }
        return {
          data: {
            parents: [{ sha: '1'.repeat(40) }],
            stats: { additions: 0, deletions: 0 },
            files: [],
          },
        };
      },
    } as unknown as GithubClient;

    const r1 = await enrichStoredCommitCodeStats({
      store,
      fs,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T14:00:00Z',
      gitFallback: fb,
      client,
      budget: createBudget(100),
      resolveLocalKey: (ev) => (ev.sourceId.startsWith('repo:') ? ev.sourceId : ev.sourceRef),
      resolveRepoFullName: async (ev) => (ev.id.endsWith(shaLocalOnly) ? undefined : 'me/app'),
    });

    expect(r1.enrichedLocal).toBe(1);
    expect(r1.enrichedApi).toBe(1);
    expect(r1.skippedMerge).toBe(1);
    expect(r1.gapsRecorded).toBe(2); // shaMerge (permanent) + shaLocalOnly (repo-unresolved)

    const events = await store.loadEvents();
    const findCommit = (sha: string) =>
      events.find((e): e is NormalizedEvent => e.kind === 'commit.authored' && e.id.endsWith(sha))!;
    const localEv = findCommit(shaSingle);
    expect(localEv.code?.filterVersion).toBe(CODE_FILTER_VERSION);
    expect(localEv.code?.rawAdded).toBe(4);
    expect(localEv.code?.adjAdded).toBe(2); // only src/app.ts (2 lines); sql & lockfile excluded!

    const apiEv = findCommit(shaApi);
    expect(apiEv.code?.adjAdded).toBe(5);
    expect(apiEv.code?.adjRemoved).toBe(2);

    const mergeEv = findCommit(shaMerge);
    expect(mergeEv.code).toBeUndefined();

    const tpEv = findCommit(shaThirdParty);
    expect(tpEv.code).toBeUndefined();

    // Idempotent second run within backoff window: 0 API calls, 0 new enrichments
    const prevHits = apiHits;
    const r2 = await enrichStoredCommitCodeStats({
      store,
      fs,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T14:00:10Z',
      gitFallback: fb,
      client,
      budget: createBudget(100),
      resolveLocalKey: (ev) => (ev.sourceId.startsWith('repo:') ? ev.sourceId : ev.sourceRef),
      resolveRepoFullName: async () => 'me/app',
    });
    expect(apiHits).toBe(prevHits);
    expect(r2.enrichedLocal).toBe(0);
    expect(r2.enrichedApi).toBe(0);
    expect(r2.alreadyCf2).toBe(2);
  });

  it('F1: reprocesses old cf2 without matching filterRevision and rejects invalid invariants', async () => {
    const { repoDir, shaSingle } = mkTempGitRepo();
    const fs = createMemoryFs();
    const store = await openStore(fs, { methodologyVersion: 'v1', owner: 'me' });
    await store.commit({
      events: [
        mkCommitEvent(shaSingle, {
          sourceId: 'repo:1',
          sourceClass: undefined,
          sourceRef: undefined,
          code: {
            rawAdded: 4,
            rawRemoved: 0,
            adjAdded: 3,
            adjRemoved: 0,
            filterVersion: 'cf2',
            methodologyVersion: 'v1',
          },
        }),
      ],
    });
    const fb = createGitFallback({ repoPath: () => repoDir });
    const res = await enrichStoredCommitCodeStats({
      store,
      fs,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T15:00:00Z',
      gitFallback: fb,
    });
    expect(res.alreadyCf2).toBe(0);
    expect(res.enrichedLocal).toBe(1);
    const updated = (await store.loadEvents()).find(
      (e): e is NormalizedEvent => e.kind === 'commit.authored',
    )!;
    expect(updated.code?.filterRevision).toBe(CODE_FILTER_REVISION);
    expect(updated.code?.adjAdded).toBe(2);
  });

  it('F2: rejects homonymous local clone via expectedRepoFullName and verifies Git/API parity on rename+binary', async () => {
    const base = mkdtempSync(join(tmpdir(), 'byetevinn-parity-'));
    tmpDirs.push(base);
    const repoDir = join(base, 'repo');
    execFileSync('git', ['init', repoDir]);
    execFileSync('git', ['-C', repoDir, 'config', 'user.email', 'me@example.test']);
    execFileSync('git', ['-C', repoDir, 'config', 'user.name', 'Me']);
    execFileSync('git', [
      '-C',
      repoDir,
      'remote',
      'add',
      'origin',
      'https://github.com/me/real-repo.git',
    ]);
    mkdirSync(join(repoDir, 'src'), { recursive: true });
    writeFileSync(join(repoDir, 'src/old.ts'), 'export const x = 1;\n');
    execFileSync('git', ['-C', repoDir, 'add', '.']);
    execFileSync('git', ['-C', repoDir, 'commit', '-m', 'c1']);
    execFileSync('git', ['-C', repoDir, 'mv', 'src/old.ts', 'src/new.ts']);
    writeFileSync(join(repoDir, 'src/new.ts'), 'export const x = 1;\nexport const y = 2;\n');
    writeFileSync(join(repoDir, 'img.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]));
    execFileSync('git', ['-C', repoDir, 'add', '.']);
    execFileSync('git', ['-C', repoDir, 'commit', '-m', 'rename+bin']);
    const shaRename = execFileSync('git', ['-C', repoDir, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();

    const wrongFb = createGitFallback({
      repoPath: () => repoDir,
      expectedRepoFullName: () => 'other/homonymous',
    });
    expect(await wrongFb.stats('repo:1', shaRename)).toBeNull();

    const rightFb = createGitFallback({
      repoPath: () => repoDir,
      expectedRepoFullName: () => 'me/real-repo',
    });
    const localFiles = (await rightFb.stats('repo:1', shaRename))!;
    const localStats = codeStats(localFiles);
    const apiStats = codeStats([
      { filename: 'src/new.ts', additions: 1, deletions: 0 },
      { filename: 'img.png', additions: 0, deletions: 0 },
    ]);
    expect(localStats).toEqual(apiStats);
  });

  it('F3: fails closed on incompatible queue version, preserves attempts on budget pause, and supports deliberate reopen', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { methodologyVersion: 'v1', owner: 'me' });
    fs.files.set(QUEUE_PATH, JSON.stringify({ version: 1, gaps: {} }));
    await expect(
      enrichStoredCommitCodeStats({
        store,
        fs,
        methodologyVersion: 'v1',
        nowIso: '2026-12-09T15:00:00Z',
      }),
    ).rejects.toThrow(StateError);

    const fs2 = createMemoryFs();
    const store2 = await openStore(fs2, { methodologyVersion: 'v1', owner: 'me' });
    const shaGap = '1'.repeat(40);
    const shaMerge = '2'.repeat(40);
    await store2.commit({ events: [mkCommitEvent(shaGap), mkCommitEvent(shaMerge)] });
    fs2.files.set(
      QUEUE_PATH,
      JSON.stringify({
        version: 2,
        filterVersion: 'cf2',
        filterRevision: CODE_FILTER_REVISION,
        methodologyVersion: 'v1',
        evidenceRevision: 'ev1',
        gaps: {
          [shaGap]: {
            status: 'exhausted',
            reason: 'api-error',
            attempts: 4,
            nextRetryAt: '2026-12-09T15:00:00Z',
            updatedAt: '2026-12-09T14:00:00Z',
          },
          [shaMerge]: {
            status: 'merge-excluded',
            reason: 'merge-commit-excluded',
            attempts: 1,
            nextRetryAt: '2026-12-09T14:00:00Z',
            updatedAt: '2026-12-09T14:00:00Z',
          },
        },
      }),
    );

    const budgetClient = {
      async rest() {
        throw new GithubError('budget-exhausted', 429, 'budget');
      },
    } as unknown as GithubClient;
    const r = await enrichStoredCommitCodeStats({
      store: store2,
      fs: fs2,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T15:00:00Z',
      evidenceRevision: 'ev1',
      reopenExhausted: true,
      client: budgetClient,
      budget: createBudget(20),
      resolveRepoFullName: async () => 'me/app',
    });
    expect(r.reopenedGaps).toBe(1);
    expect(r.stoppedByBudget).toBe(true);
    const persisted = JSON.parse((await fs2.read(QUEUE_PATH))!) as {
      gaps: Record<string, { status: string }>;
    };
    expect(persisted.gaps[shaGap]).toBeUndefined();
    expect(persisted.gaps[shaMerge]?.status).toBe('merge-excluded');
  });
});
