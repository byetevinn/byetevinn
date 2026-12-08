import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import { selectDisclosable } from '@byetevinn/metrics';
import type { Transport } from '@byetevinn/github-client';
import { runPipeline } from '../../../pipeline/pipeline.js';
import { buildLiveConfig } from '../runtime.js';
import {
  fakeGithub,
  commit,
  detail,
  type FakeState,
} from '../../../../tests/helpers/fake-github.js';
import { classifyAccountSource, isAccountSourceClassEligible } from '../account-classify.js';

const ok = (data: unknown) => ({ status: 200, headers: {}, data });

describe('A19.8: account-first aggregated publication', () => {
  it('classifies third-party-public vs private, deduplicates repo/account, enforces fail-closed eligibility', () => {
    const ctx = { login: 'me', authorizedOrgLogins: new Set(['allowed-org']) };
    expect(classifyAccountSource('oss/pub-lib', ctx, false)).toBe('third-party-public');
    expect(classifyAccountSource('oss/priv-lib', ctx, true)).toBe('third-party');
    expect(classifyAccountSource('oss/unknown-vis', ctx, undefined)).toBe('third-party');
    expect(
      isAccountSourceClassEligible('third-party-public', { allowThirdPartyPublic: true }),
    ).toBe(true);
    expect(
      isAccountSourceClassEligible('third-party-public', { allowThirdPartyPublic: false }),
    ).toBe(false);
    expect(
      isAccountSourceClassEligible('third-party', {
        allowOwnPersonal: true,
        allowAuthorizedOrgs: true,
        allowThirdPartyPublic: true,
      }),
    ).toBe(false);

    const d = selectDisclosable(
      [
        {
          id: 'pr.created:account:me:99',
          kind: 'pr.created',
          occurredAt: '2026-03-05T10:00:00Z',
          updatedAt: '2026-03-05T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'own-personal',
        },
        {
          id: 'pr.created:repo:1:99',
          kind: 'pr.created',
          occurredAt: '2026-03-05T10:00:00Z',
          updatedAt: '2026-03-05T10:00:00Z',
          sourceId: 'repo:1',
        },
        {
          id: 'pr.created:account:me:100',
          kind: 'pr.created',
          occurredAt: '2026-03-06T10:00:00Z',
          updatedAt: '2026-03-06T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party-public',
        },
        {
          id: 'pr.created:account:me:101',
          kind: 'pr.created',
          occurredAt: '2026-03-06T10:00:00Z',
          updatedAt: '2026-03-06T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
        },
        {
          id: 'pr.created:account:me:102',
          kind: 'pr.created',
          occurredAt: '2026-03-06T10:00:00Z',
          updatedAt: '2026-03-06T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'unknown',
        },
        {
          id: 'pr.created:account:me:103',
          kind: 'pr.created',
          occurredAt: '2026-03-06T10:00:00Z',
          updatedAt: '2026-03-06T10:00:00Z',
          sourceId: 'account:me',
        },
      ],
      new Set(['repo:1', 'account:me']),
      (e) =>
        !e.sourceId.startsWith('account:') ||
        isAccountSourceClassEligible(e.sourceClass, {
          allowOwnPersonal: true,
          allowThirdPartyPublic: true,
        }),
    );
    expect(d.map((e) => e.id)).toEqual(['pr.created:repo:1:99', 'pr.created:account:me:100']);
  });

  it('publishes public + eligible private/org account-first aggregates without identifiers and supports revocation', async () => {
    const fs = createMemoryFs();
    const NOW = Date.parse('2026-03-10T12:00:00Z');
    const world: FakeState = {
      calls: [],
      official: [],
      repos: [
        {
          id: 1,
          full: 'me/own-priv',
          private: true,
          languages: { TypeScript: 100 },
          commits: [commit('c-own', { date: '2026-03-05T10:00:00Z' })],
          details: { 'c-own': detail([['a.ts', 10, 2]]) },
        },
      ],
    };
    const baseTransport = fakeGithub(world);
    const transport: Transport = async (req) => {
      if (req.url === '/search/commits') {
        return ok({
          total_count: 4,
          incomplete_results: false,
          items: [
            {
              sha: 'c-own',
              commit: { author: { date: '2026-03-05T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'me/own-priv', private: true },
            },
            {
              sha: 'c-oss',
              commit: { author: { date: '2026-03-06T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'oss/pub-lib', private: false },
            },
            {
              sha: 'c-org',
              commit: { author: { date: '2026-03-07T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'allowed-org/priv', private: true },
            },
            {
              sha: 'c-secret',
              commit: { author: { date: '2026-03-08T10:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'client-secret/priv', private: true },
            },
          ],
        });
      }
      if (req.url === '/search/issues') {
        return ok({ total_count: 0, incomplete_results: false, items: [] });
      }
      return baseTransport(req);
    };
    const authBase = {
      login: 'me',
      authorized: true,
      collect: ['repo:1', 'account:me'],
      disclose: ['repo:1', 'account:me'],
      baselines: { 'repo:1': { private: true, ownerLogin: 'me' } },
      purpose: 'public',
      discloseOwnPrivateAggregates: true,
      discloseAccountAggregates: true,
      authorizedOrgs: ['allowed-org'],
    };
    fs.files.set('authorization.json', JSON.stringify(authBase));
    const cfg1 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport,
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(cfg1.blocked).toBeUndefined();
    expect(cfg1.config!.publicOrigin).toBe(false);
    expect(cfg1.config!.activityScope).toBeUndefined();
    await runPipeline({ ...cfg1.config!, bootstrap: true });
    const app1Raw = fs.files.get('published/approved.json')!;
    expect(app1Raw).not.toMatch(/own-priv|pub-lib|allowed-org|client-secret|account:/);
    const app1 = JSON.parse(app1Raw);
    const r30 = app1.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 30,
    );
    expect(r30.metrics.commitsObserved).toEqual({ status: 'partial', value: 3 });

    fs.files.set(
      'authorization.json',
      JSON.stringify({
        ...authBase,
        disclose: ['repo:1'],
        discloseAccountAggregates: false,
        authorizedOrgs: [],
      }),
    );
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport,
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline(cfg2.config!);
    const app2 = JSON.parse(fs.files.get('published/approved.json')!);
    const r30Revoked = app2.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 30,
    );
    expect(r30Revoked.metrics.commitsObserved).toEqual({ status: 'partial', value: 1 });
  });

  it('F03/F04: reconcile keeps known account/repo commits without false tombstones, revokes one org while keeping another, and downgrades public->private repo', async () => {
    const fs = createMemoryFs();
    const NOW = Date.parse('2026-03-10T12:00:00Z');
    const world: FakeState = {
      calls: [],
      official: [],
      repos: [
        {
          id: 1,
          full: 'me/own-priv',
          private: true,
          languages: { TypeScript: 100 },
          commits: [commit('c-own', { date: '2026-03-05T10:00:00Z' })],
          details: { 'c-own': detail([['a.ts', 10, 2]]) },
        },
      ],
    };
    const baseTransport = fakeGithub(world);
    let phase = 1;
    const transport: Transport = async (req) => {
      if (req.url === '/search/commits') {
        const items = [
          {
            sha: 'c-own',
            commit: { author: { date: '2026-03-05T10:00:00Z' } },
            author: { login: 'me' },
            committer: { login: 'me' },
            repository: { full_name: 'me/own-priv', private: true },
          },
          {
            sha: 'c-orga',
            commit: { author: { date: '2026-03-06T10:00:00Z' } },
            author: { login: 'me' },
            committer: { login: 'me' },
            repository: { full_name: 'org-a/app', private: true },
          },
          {
            sha: 'c-orgb',
            commit: { author: { date: '2026-03-07T10:00:00Z' } },
            author: { login: 'me' },
            committer: { login: 'me' },
            repository: { full_name: 'org-b/app', private: true },
          },
          {
            sha: 'c-flip',
            commit: { author: { date: '2026-03-08T10:00:00Z' } },
            author: { login: 'me' },
            committer: { login: 'me' },
            repository: { full_name: 'ext/flip', private: phase >= 2 },
          },
          ...(phase === 1
            ? [
                {
                  sha: 'c-flip-old',
                  commit: { author: { date: '2026-02-01T10:00:00Z' } },
                  author: { login: 'me' },
                  committer: { login: 'me' },
                  repository: { full_name: 'ext/flip', private: false },
                },
              ]
            : [
                {
                  sha: 'c-new',
                  commit: { author: { date: '2026-03-09T10:00:00Z' } },
                  author: { login: 'me' },
                  committer: { login: 'me' },
                  repository: { full_name: 'org-b/app', private: true },
                },
              ]),
        ];
        return ok({ total_count: items.length, incomplete_results: false, items });
      }
      if (req.url === '/search/issues')
        return ok({ total_count: 0, incomplete_results: false, items: [] });
      return baseTransport(req);
    };
    const authBase = {
      login: 'me',
      authorized: true,
      collect: ['repo:1', 'account:me'],
      disclose: ['repo:1', 'account:me'],
      baselines: { 'repo:1': { private: true, ownerLogin: 'me' } },
      purpose: 'public',
      discloseOwnPrivateAggregates: true,
      discloseAccountAggregates: true,
      authorizedOrgs: ['org-a', 'org-b'],
    };
    fs.files.set('authorization.json', JSON.stringify(authBase));
    const cfg1 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport,
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline({ ...cfg1.config!, bootstrap: true });
    const app1 = JSON.parse(fs.files.get('published/approved.json')!);
    expect(
      app1.periods.find(
        (p: { period: { granularity: string; days?: number } }) =>
          p.period.granularity === 'rolling' && p.period.days === 30,
      ).metrics.commitsObserved.value,
    ).toBe(4);

    // Phase 2: reconcile with existing c-own/c-orga/c-orgb + flipped private c-flip + new c-new; revoke org-a keeping org-b
    phase = 2;
    fs.files.set('authorization.json', JSON.stringify({ ...authBase, authorizedOrgs: ['org-b'] }));
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport,
      base: {
        mode: 'reconcile',
        reconcileDays: 14,
        owner: 'me',
        methodologyVersion: 'm1',
        budget: 200,
        dryRun: false,
      },
    });
    const res2 = await runPipeline(cfg2.config!);
    expect(res2.reconcile?.removed).toBe(0);
    const app2 = JSON.parse(fs.files.get('published/approved.json')!);
    // Remaining eligible: c-own (1) + c-orgb (1) + c-new (1) = 3; c-orga (revoked) & c-flip/c-flip-old (quarantined) excluded!
    expect(
      app2.periods.find(
        (p: { period: { granularity: string; days?: number } }) =>
          p.period.granularity === 'rolling' && p.period.days === 30,
      ).metrics.commitsObserved.value,
    ).toBe(3);
    expect(
      app2.periods.find(
        (p: { period: { granularity: string; days?: number } }) =>
          p.period.granularity === 'rolling' && p.period.days === 365,
      ).metrics.commitsObserved.value,
    ).toBe(3);
    const quarantineRaw = fs.files.get('indexes/source-quarantine.json') ?? '';
    expect(quarantineRaw).toContain('pub:');
    expect(quarantineRaw).not.toMatch(/ext\/flip|org-a|org-b|own-priv/);
  });
});
