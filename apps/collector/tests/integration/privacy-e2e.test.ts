import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs } from '@byetevinn/storage';
import { runPipeline } from '../../src/pipeline/pipeline.js';
import { buildLiveConfig } from '../../src/collectors/github/runtime.js';
import { commit, detail, fakeGithub, type FakeState } from '../helpers/fake-github.js';

/**
 * End-to-end privacy check of the local pipeline (issue #8): synthetic canaries are injected at every
 * boundary the collectors read from (repository names, commit messages, authors, file names,
 * PR/issue actors) and must not appear in anything public, in logs, in reports or in errors.
 * Private storage is allowed to hold identifiers (never messages, file names or names of people).
 */
const C = {
  repo: 'canary-org/canary-secret-repo',
  msg: 'CANARY-COMMIT-MESSAGE-4711',
  file: 'canary-secret-file.ts',
  person: 'canary-third-party-person',
  token: 'ghp_' + 'c'.repeat(36),
};
const NOW = Date.parse('2026-03-10T15:00:00Z');
const ALL = Object.values(C);

const world = (): FakeState => ({
  calls: [],
  repos: [
    {
      id: 7,
      full: C.repo,
      private: true,
      commits: [
        commit('s1', { date: '2026-03-04T15:00:00Z', message: C.msg }),
        commit('s2', { date: '2026-03-05T15:00:00Z', message: `${C.msg} 2` }),
      ],
      details: { s1: detail([[C.file, 12, 3]]), s2: detail([[C.file, 8, 1]]) },
      prs: [
        {
          databaseId: 70,
          createdAt: '2026-03-01T10:00:00Z',
          updatedAt: '2026-03-03T10:00:00Z',
          mergedAt: '2026-03-02T10:00:00Z',
          closedAt: '2026-03-02T10:00:00Z',
          author: { login: 'me' },
          mergedBy: { login: C.person },
          reviews: { totalCount: 0, nodes: [] },
        },
        {
          databaseId: 71,
          createdAt: '2026-03-01T10:00:00Z',
          updatedAt: '2026-03-03T10:00:00Z',
          mergedAt: null,
          closedAt: null,
          author: { login: C.person },
          mergedBy: null,
          reviews: {
            totalCount: 1,
            nodes: [
              { databaseId: 700, submittedAt: '2026-03-03T09:00:00Z', author: { login: 'me' } },
            ],
          },
        },
      ],
    },
  ],
});

const auth = (disclose: string[]) =>
  JSON.stringify({
    login: 'me',
    emails: [],
    excludedLogins: [],
    authorized: true,
    collect: ['repo:7'],
    disclose,
    baselines: { 'repo:7': { private: true, ownerLogin: 'canary-org' } },
  });

afterEach(() => vi.restoreAllMocks());

describe('privacy end to end', () => {
  it('no canary reaches public outputs, logs, reports, errors or the next snapshot', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'error', 'warn', 'info', 'debug'] as const)
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
    const fs = createMemoryFs();
    fs.files.set('authorization.json', auth(['repo:7']));
    const w = world();
    const client = createGithubClient({
      transport: fakeGithub(w),
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    });
    const reports: string[] = [];
    for (const now of [NOW, NOW + 3_600_000]) {
      const live = await buildLiveConfig({
        fs,
        env: {},
        now: () => now,
        client,
        base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 500, dryRun: false },
      });
      reports.push(
        JSON.stringify(
          await runPipeline({
            ...live.config!,
            bootstrap: true,
            initialDays: 20,
            policy: { minCount: 2 },
          }),
        ),
        JSON.stringify(live.inventory),
      );
    }
    const publicFiles = ['published/approved.json', 'published/hashes.json'].map(
      (p) => fs.files.get(p) ?? '',
    );
    expect(publicFiles[0]).toContain('"commitsObserved"'); // something real was produced
    for (const text of [...publicFiles, ...reports, logs.join('\n')])
      for (const c of ALL) expect(text).not.toContain(c);
    // Private state keeps identifiers but never messages, file names, third parties or tokens.
    const privateState = [...fs.files.entries()]
      .filter(([k]) => !k.startsWith('inventory/') && k !== 'authorization.json')
      .map(([, v]) => v)
      .join('\n');
    for (const c of [C.msg, C.file, C.person, C.token]) expect(privateState).not.toContain(c);
    expect(fs.files.get('inventory/latest.json')).toContain(C.repo); // names live only in the private inventory
  });

  it('an error from upstream never surfaces its text', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', auth(['repo:7']));
    const w = world();
    const base = fakeGithub(w);
    const client = createGithubClient({
      transport: async (req) =>
        req.url.includes('/commits') && !req.url.endsWith('/commits')
          ? { status: 500, headers: {}, data: { message: C.token } }
          : base(req),
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    });
    const live = await buildLiveConfig({
      fs,
      env: {},
      now: () => NOW,
      client,
      base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 500, dryRun: false },
    });
    const r = JSON.stringify(
      await runPipeline({ ...live.config!, bootstrap: true, initialDays: 20 }),
    );
    expect(r).not.toContain(C.token);
    expect(r).not.toContain('Not Found');
  });

  it('collection-only repositories contribute nothing public, coverage included', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', auth([]));
    const client = createGithubClient({ transport: fakeGithub(world()) });
    const live = await buildLiveConfig({
      fs,
      env: {},
      now: () => NOW,
      client,
      base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 500, dryRun: false },
    });
    await runPipeline({
      ...live.config!,
      bootstrap: true,
      initialDays: 20,
      policy: { minCount: 2 },
    });
    const dataset = JSON.parse(fs.files.get('published/approved.json')!);
    expect(dataset.coverage.every((c: { status: string }) => c.status === 'unavailable')).toBe(
      true,
    );
    for (const p of dataset.periods)
      for (const v of Object.values(p.metrics) as Array<{ status: string }>)
        expect(['unavailable', 'future', 'suppressed']).toContain(v.status);
    expect(dataset.records).toEqual([]);
  });
});
