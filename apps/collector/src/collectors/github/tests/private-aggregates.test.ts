import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import {
  commit,
  detail,
  fakeGithub,
  type FakeState,
} from '../../../../tests/helpers/fake-github.js';
import { runPipeline } from '../../../pipeline/pipeline.js';
import { buildLiveConfig } from '../runtime.js';

const NOW = Date.parse('2026-03-10T12:00:00Z');

function baseWorld(): FakeState {
  return {
    calls: [],
    official: [],
    repos: [
      {
        id: 1,
        full: 'me/public-app',
        private: false,
        languages: { TypeScript: 100 },
        commits: [commit('c1', { date: '2026-03-05T10:00:00Z' })],
        details: { c1: detail([['src/index.ts', 20, 4]]) },
      },
      {
        id: 2,
        full: 'acme/third-party-private',
        private: true,
        languages: { TypeScript: 100 },
        commits: [commit('t1', { date: '2026-03-06T10:00:00Z' })],
        details: { t1: detail([['secret.ts', 50, 10]]) },
      },
      {
        id: 4,
        full: 'me/own-private-vault',
        private: true,
        languages: { TypeScript: 100 },
        commits: [commit('p1', { date: '2026-03-07T10:00:00Z' })],
        details: { p1: detail([['vault.ts', 30, 5]]) },
      },
      {
        id: 5,
        full: 'me/unlisted-private',
        private: true,
        languages: { TypeScript: 100 },
        commits: [commit('u1', { date: '2026-03-08T10:00:00Z' })],
        details: { u1: detail([['unlisted.ts', 40, 2]]) },
      },
    ],
  };
}

describe('authorized own private aggregates in public mode', () => {
  it('blocks private repos by default and allows allowlisted own privates with dailyGranularity when opted-in', async () => {
    const fs = createMemoryFs();
    const w = baseWorld();
    const baselines = {
      'repo:1': { private: false, ownerLogin: 'me' },
      'repo:2': { private: true, ownerLogin: 'acme' },
      'repo:4': { private: true, ownerLogin: 'me' },
    };

    // Conservative default: discloseOwnPrivateAggregates=false excludes repo:4
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:2', 'repo:4'],
        disclose: ['repo:1', 'repo:2', 'repo:4'],
        baselines,
        purpose: 'public',
        dailyGranularity: true,
        officialAggregate: 'withheld',
      }),
    );
    const def = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(def.config!.authorization.disclose.has('repo:1')).toBe(true);
    expect(def.config!.authorization.disclose.has('repo:4')).toBe(false);
    expect(def.config!.authorization.disclose.has('repo:2')).toBe(false);
    expect(def.config!.dailyGranularity).toBe(true);

    // Explicit opt-in: includes repo:4 (own private), excludes repo:2 (third party) and repo:5 (unlisted),
    // forces dailyGranularity=false, sets dataScope='private-aggregates', leaks zero identifiers
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:2', 'repo:4', 'repo:5'],
        disclose: ['repo:1', 'repo:2', 'repo:4', 'repo:5'],
        baselines,
        purpose: 'public',
        discloseOwnPrivateAggregates: true,
        dailyGranularity: true,
        officialAggregate: 'withheld',
      }),
    );
    const opt = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(opt.config!.authorization.disclose.has('repo:1')).toBe(true);
    expect(opt.config!.authorization.disclose.has('repo:4')).toBe(true);
    expect(opt.config!.authorization.disclose.has('repo:2')).toBe(false);
    expect(opt.config!.authorization.disclose.has('repo:5')).toBe(false);
    expect(opt.config!.dailyGranularity).toBe(true);
    expect(opt.config!.publicOrigin).toBe(false);
    expect(opt.config!.localOnly).toBeUndefined();
    expect(opt.config!.policy).toMatchObject({
      ownCountsAuthorized: true,
      officialPubliclyVerified: false,
    });

    const res = await runPipeline({
      ...opt.config!,
      bootstrap: true,
      initialDays: 20,
      policy: { ...opt.config!.policy, minCount: 2 },
    });
    expect(res.exitCode).toBe(0);
    const approvedRaw = fs.files.get('published/approved.json')!;
    const approved = JSON.parse(approvedRaw);
    expect(approved.dataScope).toBe('private-aggregates');
    expect(approved.granularity.day).toBe('available');
    expect(approvedRaw).not.toContain('own-private-vault');
    expect(approvedRaw).not.toContain('third-party-private');
    expect(approvedRaw).not.toContain('unlisted-private');
    expect(approvedRaw).not.toContain('repo:4');
  });

  it('suspends disclosure when a private repo owner changes (revocation)', async () => {
    const fs = createMemoryFs();
    const w = baseWorld();
    w.repos[2] = { ...w.repos[2]!, full: 'org/own-private-vault' };
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:4'],
        disclose: ['repo:1', 'repo:4'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:4': { private: true, ownerLogin: 'me' },
        },
        purpose: 'public',
        discloseOwnPrivateAggregates: true,
        dailyGranularity: false,
        officialAggregate: 'withheld',
      }),
    );
    const res = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(res.suspended).toBe(1);
    expect(res.config!.authorization.disclose.has('repo:4')).toBe(false);
  });

  it('keeps ownCountsAuthorized=true when disclosed own fork is excluded from runtime collect', async () => {
    const fs = createMemoryFs();
    const w = baseWorld();
    w.repos.push({
      id: 5,
      full: 'me/own-fork',
      private: false,
      fork: true,
      languages: { TypeScript: 100 },
      commits: [],
      details: {},
    });
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:4', 'repo:5'],
        disclose: ['repo:1', 'repo:4', 'repo:5'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:4': { private: true, ownerLogin: 'me' },
          'repo:5': { private: false, ownerLogin: 'me' },
        },
        purpose: 'public',
        discloseOwnPrivateAggregates: true,
        dailyGranularity: false,
        officialAggregate: 'withheld',
      }),
    );
    const res = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(res.config!.authorization.collect.has('repo:5')).toBe(false);
    expect(res.config!.authorization.disclose.has('repo:5')).toBe(true);
    expect(res.config!.policy?.ownCountsAuthorized).toBe(true);
  });

  it('authorizes ownCountsAuthorized and dailyGranularity for public org/third-party repos and account-first without explicit repos, while blocking unauthorized private orgs', async () => {
    const fs = createMemoryFs();
    const w = baseWorld();
    w.repos.push({
      id: 6,
      full: 'org/public-lib',
      private: false,
      languages: { TypeScript: 100 },
      commits: [],
      details: {},
    });
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'repo:6'],
        disclose: ['repo:1', 'repo:6'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'repo:6': { private: false, ownerLogin: 'org' },
        },
        purpose: 'public',
        discloseOwnPrivateAggregates: false,
        dailyGranularity: true,
        officialAggregate: 'withheld',
      }),
    );
    const pubOrg = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(pubOrg.config!.policy?.ownCountsAuthorized).toBe(true);
    expect(pubOrg.config!.dailyGranularity).toBe(true);

    // Account-first authorized mode without explicit repo: entries
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['account:me'],
        disclose: ['account:me'],
        baselines: {},
        purpose: 'public',
        discloseOwnPrivateAggregates: true,
        discloseAccountAggregates: true,
        authorizedOrgs: ['consent-org'],
        dailyGranularity: true,
        officialAggregate: 'withheld',
      }),
    );
    const accOnly = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(accOnly.config!.policy?.ownCountsAuthorized).toBe(true);
    expect(accOnly.config!.dailyGranularity).toBe(true);

    // Negative: unauthorized third-party private repo (not in authorizedOrgs) is excluded and never authorized
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:2'],
        disclose: ['repo:2'],
        baselines: { 'repo:2': { private: true, ownerLogin: 'acme' } },
        purpose: 'public',
        discloseOwnPrivateAggregates: true,
        dailyGranularity: true,
        officialAggregate: 'withheld',
      }),
    );
    const unauth = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(w),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(unauth.config!.authorization.disclose.has('repo:2')).toBe(false);
    expect(unauth.config!.policy?.ownCountsAuthorized).toBe(false);
  });
});
