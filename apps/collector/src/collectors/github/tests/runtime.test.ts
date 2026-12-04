import { describe, expect, it } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs } from '@byetevinn/storage';
import { runPipeline } from '../../../pipeline/pipeline.js';
import { buildLiveConfig } from '../runtime.js';
import {
  commit,
  detail,
  fakeGithub,
  type FakeState,
} from '../../../../tests/helpers/fake-github.js';

const NOW = Date.parse('2026-03-10T15:00:00Z');
const PRIVATE_NAME = 'acme/internal-billing-repo';

const world = (): FakeState => ({
  calls: [],
  official: [{ date: '2026-03-02', contributionCount: 3 }],
  repos: [
    {
      id: 1,
      full: 'me/pub',
      languages: { TypeScript: 100 },
      commits: [
        commit('a1', { date: '2026-03-04T15:00:00Z' }),
        commit('a2', { date: '2026-03-05T15:00:00Z' }),
      ],
      details: { a1: detail([['src/a.ts', 10, 1]]), a2: detail([['src/b.ts', 5, 5]]) },
    },
    {
      id: 2,
      full: PRIVATE_NAME,
      private: true,
      commits: [commit('b1', { date: '2026-03-06T15:00:00Z' })],
      details: { b1: detail([['secret.ts', 99, 0]]) },
    },
    { id: 3, full: 'me/not-authorized', commits: [commit('c1', { date: '2026-03-06T15:00:00Z' })] },
  ],
});

const authFile = (over: object = {}) =>
  JSON.stringify({
    login: 'me',
    emails: [],
    excludedLogins: ['metrics-bot'],
    authorized: true,
    officialAggregate: 'acknowledged',
    collect: ['repo:1', 'repo:2', 'official:me'],
    disclose: ['repo:1', 'official:me'],
    baselines: {
      'repo:1': { private: false, ownerLogin: 'me' },
      'official:me': { private: false, ownerLogin: 'me' },
    },
    ...over,
  });

async function live(
  fs: ReturnType<typeof createMemoryFs>,
  w: FakeState,
  env: NodeJS.ProcessEnv = { GITHUB_TOKEN: 'x' },
  now = NOW,
) {
  const client = createGithubClient({
    transport: fakeGithub(w),
    retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
  });
  return buildLiveConfig({
    fs,
    env,
    now: () => now,
    client,
    base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 500, dryRun: false },
  });
}

describe('live runtime (fake GitHub)', () => {
  it('collects authorized sources, discloses only the allowlisted ones and leaks no names', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authFile());
    const w = world();
    const { config, inventory } = await live(fs, w);
    expect(inventory).toMatchObject({ total: 3, added: 3 });
    const report = await runPipeline({
      ...config!,
      bootstrap: true,
      initialDays: 20,
      policy: { minCount: 2 },
    });
    expect(report.exitCode).not.toBe(3);
    expect(JSON.stringify(report)).not.toContain('internal-billing');
    const dataset = JSON.parse(fs.files.get('published/approved.json')!);
    expect(dataset.synthetic).toBe(false);
    expect(JSON.stringify(dataset)).not.toMatch(/internal-billing|not-authorized|acme/);
    const stored = [...fs.files.entries()]
      .filter(([k]) => k.startsWith('events/'))
      .map(([, v]) => v)
      .join('');
    expect(stored).toContain('commit.authored:global:b1'); // collected (authorized for collection)…
    expect(stored).not.toContain('c1'); // …but the unlisted repository was never collected
    const march = dataset.periods.find((p: any) => p.period.month === '2026-03');
    // Only the disclosed repository's commits: 2 (private repo's b1 excluded from the public figure).
    expect(march.metrics.commitsObserved.value).toBe(2);
    expect(march.metrics.officialContributions.value).toBe(3);
    expect(dataset.languages).toEqual([
      { basis: 'repository-bytes', language: 'TypeScript', percent: 100 },
      { basis: 'observed-changes', language: 'TypeScript', percent: 100 },
    ]);
    expect(w.calls.some((c) => c.includes('not-authorized'))).toBe(false);
  });

  it('meters discovery, collectors, retries and languages in ONE budget per kind and never exceeds it', async () => {
    for (const limit of [3, 6, 10, 40]) {
      const fs = createMemoryFs();
      fs.files.set('authorization.json', authFile());
      const w = world();
      const live = await buildLiveConfig({
        fs,
        env: { GITHUB_TOKEN: 'x' },
        now: () => NOW,
        transport: fakeGithub(w),
        base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: limit, dryRun: false },
      });
      const calls = () => ({
        rest: w.calls.filter((c) => c.startsWith('GET')).length,
        graphql: w.calls.filter((c) => c.includes('graphql')).length,
      });
      if (live.config !== null)
        await runPipeline({
          ...live.config,
          bootstrap: true,
          initialDays: 20,
          policy: { minCount: 2 },
        });
      expect(calls().rest, `rest ${limit}`).toBeLessThanOrEqual(limit);
      expect(calls().graphql, `graphql ${limit}`).toBeLessThanOrEqual(limit);
    }
  });

  it('suspends disclosure after a visibility change until re-authorized', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authFile());
    const w = world();
    await runPipeline({
      ...(await live(fs, w)).config!,
      bootstrap: true,
      initialDays: 20,
      policy: { minCount: 2 },
    });
    w.repos[0]!.private = true;
    const second = await live(fs, w, { GITHUB_TOKEN: 'x' }, NOW + 3_600_000);
    expect(second.suspended).toBe(1);
    expect(second.inventory?.visibilityChanged).toBe(1);
    const r = await runPipeline({
      ...second.config!,
      bootstrap: true,
      initialDays: 20,
      policy: { minCount: 2 },
    });
    expect(r.publish?.change).toBe('authorization');
    const dataset = JSON.parse(fs.files.get('published/approved.json')!);
    expect(dataset.coverage.find((c: any) => c.source === 'commits').status).toBe('unavailable');
    const march = dataset.periods.find((p: any) => p.period.month === '2026-03');
    expect(march.metrics.commitsObserved.status).toBe('unavailable');
  });

  it('blocks without the maintainer file, with an invalid file or without a token', async () => {
    const fs = createMemoryFs();
    expect((await live(fs, world())).blocked).toBe('authorization-file-missing');
    fs.files.set('authorization.json', '{"login":"me"}');
    expect((await live(fs, world())).blocked).toBe('authorization-file-invalid');
    fs.files.set('authorization.json', authFile());
    const noToken = await buildLiveConfig({
      fs,
      env: {},
      now: () => NOW,
      base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 5, dryRun: false },
    });
    expect(noToken.blocked).toBe('token-missing');
  });

  it('does not publish when the maintainer has not authorized disclosure', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authFile({ authorized: false }));
    const { config } = await live(fs, world());
    const r = await runPipeline({ ...config!, bootstrap: true });
    expect(r.blocked).toBe('disclosure-not-authorized');
    expect(fs.files.has('published/approved.json')).toBe(false);
  });

  it('dry-run neither stores the inventory nor changes anything', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authFile());
    const client = createGithubClient({ transport: fakeGithub(world()) });
    const { config } = await buildLiveConfig({
      fs,
      env: {},
      now: () => NOW,
      client,
      base: { mode: 'sync', owner: 't', methodologyVersion: 'm1', budget: 500, dryRun: true },
    });
    await runPipeline({ ...config!, bootstrap: true, initialDays: 20, policy: { minCount: 2 } });
    expect([...fs.files.keys()]).toEqual(['authorization.json']);
  });

  it('never discloses the official aggregate only because official:<login> is allowlisted', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authFile({ officialAggregate: undefined }));
    const { config } = await live(fs, world());
    expect(config!.authorization.disclose.has('official:me')).toBe(false);
    expect(config!.authorization.collect.has('official:me')).toBe(true);
    await runPipeline({ ...config!, bootstrap: true, initialDays: 20, policy: { minCount: 2 } });
    const dataset = JSON.parse(fs.files.get('published/approved.json')!);
    const march = dataset.periods.find((p: any) => p.period.month === '2026-03');
    expect(march.metrics.officialContributions?.value ?? null).not.toBe(3);
  });

  it('isolates own private repos to local-only purpose, blocks third-party privates and leaks no identifiers', async () => {
    const fs = createMemoryFs();
    const w: FakeState = {
      ...world(),
      repos: [
        ...world().repos,
        {
          id: 4,
          full: 'me/my-private-secret',
          private: true,
          commits: [commit('p1', { date: '2026-03-07T15:00:00Z' })],
          details: { p1: detail([['private-file.ts', 12, 2]]) },
        },
      ],
    };
    const baselines = {
      'repo:1': { private: false, ownerLogin: 'me' },
      'repo:2': { private: true, ownerLogin: 'acme' },
      'repo:4': { private: true, ownerLogin: 'me' },
    };
    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'public',
        collect: ['repo:1', 'repo:2', 'repo:4'],
        disclose: ['repo:1', 'repo:2', 'repo:4'],
        baselines,
      }),
    );
    const pubCfg = await live(fs, w);
    expect(pubCfg.config!.authorization.disclose.has('repo:2')).toBe(false);
    expect(pubCfg.config!.authorization.disclose.has('repo:4')).toBe(false);
    expect(pubCfg.config!.localOnly).toBeUndefined();

    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'local-only',
        collect: ['repo:1', 'repo:2', 'repo:4'],
        disclose: ['repo:1', 'repo:2', 'repo:4'],
        baselines,
      }),
    );
    const localCfg = await live(fs, w);
    expect(localCfg.config!.authorization.disclose.has('repo:4')).toBe(true);
    expect(localCfg.config!.authorization.disclose.has('repo:2')).toBe(false);
    expect(localCfg.config!.localOnly).toBe(true);
    expect(localCfg.config!.allMonths).toBe(true);
    const res = await runPipeline({
      ...localCfg.config!,
      bootstrap: true,
      initialDays: 20,
      policy: { minCount: 2 },
    });
    expect(res.blocked).toBeUndefined();
    expect(res).toMatchObject({ exitCode: 0 });
    const rawApproved = fs.files.get('published/approved.json')!;
    const approved = JSON.parse(rawApproved);
    expect(approved.localOnly).toBe(true);
    expect(rawApproved).not.toContain('my-private-secret');
    expect(rawApproved).not.toContain('internal-billing-repo');
    expect(rawApproved).not.toContain('acme');
    expect(rawApproved).not.toContain('repo:4');
  });

  it('A8: enables daily granularity locally for local-only own repos while keeping public private-daily blocked', async () => {
    const fs = createMemoryFs();
    const w: FakeState = {
      ...world(),
      repos: [
        ...world().repos,
        {
          id: 4,
          full: 'me/my-private-secret',
          private: true,
          commits: [commit('p1', { date: '2026-03-07T15:00:00Z' })],
          details: { p1: detail([['private-file.ts', 12, 2]]) },
        },
      ],
    };
    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'local-only',
        dailyGranularity: true,
        collect: ['repo:1', 'repo:4'],
        disclose: ['repo:1', 'repo:4'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:4': { private: true, ownerLogin: 'me' },
        },
      }),
    );
    const localCfg = await live(fs, w);
    const res = await runPipeline({ ...localCfg.config!, bootstrap: true, initialDays: 20 });
    expect(res.exitCode).toBe(0);
    const approved = JSON.parse(fs.files.get('published/approved.json')!);
    expect(approved.localOnly).toBe(true);
    expect(approved.granularity.day).toBe('available');
    const hist = approved.periods.find((p: any) => p.period.granularity === 'history');
    expect(hist.metrics.commitsObserved).toEqual({ status: 'partial', value: 3 });

    // A10: local-only with official:<login> acknowledged keeps official separate from observed and never publicOrigin
    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'local-only',
        dailyGranularity: true,
        officialAggregate: 'acknowledged',
        collect: ['repo:1', 'repo:4', 'official:me'],
        disclose: ['repo:1', 'repo:4', 'official:me'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:4': { private: true, ownerLogin: 'me' },
          'official:me': { private: false, ownerLogin: 'me' },
        },
      }),
    );
    const offCfg = await live(fs, w);
    expect(offCfg.config!.publicOrigin).toBe(false);
    expect(offCfg.config!.localOnly).toBe(true);
    const offRes = await runPipeline({ ...offCfg.config!, initialDays: 20 });
    expect(offRes.exitCode).toBe(0);
    const offApproved = JSON.parse(fs.files.get('published/approved.json')!);
    expect(offApproved.localOnly).toBe(true);
    const offHist = offApproved.periods.find((p: any) => p.period.granularity === 'history');
    expect(offHist.metrics.officialContributions).toEqual({ status: 'partial', value: 3 });
    expect(offHist.metrics.commitsObserved).toEqual({ status: 'partial', value: 3 });
  });

  it('enables account-activity only in local-only mode, deduplicates repo-owned, and revokes cleanly', async () => {
    const fs = createMemoryFs();
    const w = world();
    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'public',
        accountActivity: true,
        collect: ['repo:1', 'account:me'],
        disclose: ['repo:1', 'account:me'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    const blockedPublic = await live(fs, w);
    expect(blockedPublic.blocked).toBe('account-activity-requires-local-only');

    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'local-only',
        accountActivity: true,
        dailyGranularity: true,
        collect: ['repo:1', 'account:me'],
        disclose: ['repo:1', 'account:me'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    const cfg = await live(fs, w);
    expect(cfg.config!.activityScope).toBe('account-activity');
    expect(cfg.config!.sources.some((s) => s.id === 'account:me')).toBe(true);
    expect(cfg.config!.collectors.some((c) => c.name === 'account-commits')).toBe(true);

    // Revoking accountActivity drops account:me & activityScope
    fs.files.set(
      'authorization.json',
      authFile({
        purpose: 'local-only',
        accountActivity: false,
        dailyGranularity: true,
        collect: ['repo:1', 'account:me'],
        disclose: ['repo:1', 'account:me'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    const revoked = await live(fs, w);
    expect(revoked.config!.activityScope).toBeUndefined();
    expect(revoked.config!.sources.some((s) => s.id === 'account:me')).toBe(false);
  });
});
