import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { budgetedTransport, createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs } from '@byetevinn/storage';
import { createBudget } from '../../collectors/types.js';
import { AuthorizationFileSchema } from '../../collectors/github/runtime-auth.js';
import { resolveEffectiveProbeContext } from '../reclassify-probe.js';

const baseAuth = (over: Record<string, unknown> = {}) =>
  AuthorizationFileSchema.parse({
    login: 'me',
    authorized: true,
    collect: ['account:me', 'repo:1'],
    disclose: ['account:me', 'repo:1'],
    baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
    purpose: 'public',
    discloseOwnPrivateAggregates: true,
    discloseAccountAggregates: true,
    authorizedOrgs: ['consent-org'],
    ...over,
  });

const pubRef = (repo: string) =>
  `pub:${createHash('sha256').update(repo.toLowerCase()).digest('hex').slice(0, 16)}`;

describe('resolveEffectiveProbeContext (P0/P1)', () => {
  it('fails closed when authorized=false or account:<login> is outside collect/disclose', async () => {
    const fs = createMemoryFs();
    const client = createGithubClient({
      transport: async () => ({ status: 200, headers: {}, data: [] }),
    });

    const unauth = await resolveEffectiveProbeContext({
      auth: baseAuth({ authorized: false }),
      client,
      fs,
      budget: createBudget({ rest: 10, graphql: 10 }),
    });
    expect(unauth.authorized).toBe(false);
    expect(unauth.denyReason).toBe('not-authorized');
    expect(
      await unauth.probe({
        id: 'pr.created:account:me:1',
        kind: 'pr.created',
        occurredAt: '2026-11-10T10:00:00Z',
        sourceId: 'account:me',
        sourceClass: 'third-party',
        updatedAt: '2026-11-10T10:00:00Z',
      }),
    ).toEqual({ kind: 'restricted', reason: 'not-authorized' });

    const noDisclose = await resolveEffectiveProbeContext({
      auth: baseAuth({ disclose: ['repo:1'] }),
      client,
      fs,
      budget: createBudget({ rest: 10, graphql: 10 }),
    });
    expect(noDisclose.authorized).toBe(false);
    expect(noDisclose.denyReason).toBe('account-not-in-allowlist');
  });

  it('enforces quarantine, unconsented orgs, and live inventory privatization/owner changes', async () => {
    const fs = createMemoryFs();
    await fs.writeAtomic(
      'indexes/source-quarantine.json',
      JSON.stringify({ refs: [pubRef('other/quarantined-pub')] }),
    );
    const budget = createBudget({ rest: 50, graphql: 50 });
    const client = createGithubClient({
      transport: budgetedTransport(async (req) => {
        if (req.url === '/user/repos') {
          return {
            status: 200,
            headers: {},
            data: [
              // repo:1 was baseline private=false, owner=me, now private=true and owner=other (revoked!)
              {
                id: 1,
                full_name: 'other/revoked-repo',
                private: true,
                fork: false,
                archived: false,
                disabled: false,
                owner: { type: 'User', login: 'other' },
                permissions: { pull: true },
                pushed_at: '2026-11-10T00:00:00Z',
              },
            ],
          };
        }
        if (req.url === '/search/issues') {
          return {
            status: 200,
            headers: {},
            data: {
              total_count: 2,
              incomplete_results: false,
              items: [
                {
                  id: 10,
                  number: 1,
                  repository_url: 'https://api.github.com/repos/other/quarantined-pub',
                  created_at: '2026-11-10T10:00:00Z',
                  updated_at: '2026-11-10T10:00:00Z',
                  user: { login: 'me' },
                  pull_request: { merged_at: null },
                },
                {
                  id: 11,
                  number: 2,
                  repository_url: 'https://api.github.com/repos/unconsented-org/app',
                  created_at: '2026-11-10T11:00:00Z',
                  updated_at: '2026-11-10T11:00:00Z',
                  user: { login: 'me' },
                  pull_request: { merged_at: null },
                },
              ],
            },
          };
        }
        if (req.url === '/repos/other/quarantined-pub') {
          return { status: 200, headers: {}, data: { private: false } };
        }
        if (req.url === '/repos/unconsented-org/app') {
          return { status: 200, headers: {}, data: { private: true } };
        }
        return { status: 404, headers: {}, data: {} };
      }, budget),
    });

    const ctx = await resolveEffectiveProbeContext({ auth: baseAuth(), client, fs, budget });
    expect(ctx.authorized).toBe(true);
    expect(budget.spent().rest).toBeGreaterThan(0);

    // Quarantined public repo -> restricted
    const qRes = await ctx.probe({
      id: 'pr.created:account:me:10',
      kind: 'pr.created',
      occurredAt: '2026-11-10T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-10T10:00:00Z',
    });
    expect(qRes?.kind).toBe('restricted');

    // Unconsented private org -> restricted
    const orgRes = await ctx.probe({
      id: 'pr.created:account:me:11',
      kind: 'pr.created',
      occurredAt: '2026-11-10T11:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-10T11:00:00Z',
    });
    expect(orgRes?.kind).toBe('restricted');
  });

  it('proves merged PRs on merge date across pagination and treats incomplete_results/budget as retryable', async () => {
    const fs = createMemoryFs();
    const budget = createBudget({ rest: 50, graphql: 50 });
    const client = createGithubClient({
      transport: budgetedTransport(async (req) => {
        if (req.url === '/user/repos') return { status: 200, headers: {}, data: [] };
        if (req.url === '/search/issues') {
          const q = String(req.params?.['q'] ?? '');
          const page = Number(req.params?.['page'] ?? 1);
          if (q.includes('is:merged')) {
            if (page === 1) {
              return {
                status: 200,
                headers: {},
                data: {
                  total_count: 101,
                  incomplete_results: false,
                  items: Array.from({ length: 100 }, (_, i) => ({
                    id: 1000 + i,
                    number: i + 1,
                    repository_url: 'https://api.github.com/repos/consent-org/service',
                    created_at: '2026-10-01T10:00:00Z',
                    updated_at: '2026-11-12T10:00:00Z',
                    user: { login: 'me' },
                    pull_request: { merged_at: '2026-11-12T10:00:00Z' },
                  })),
                },
              };
            }
            return {
              status: 200,
              headers: {},
              data: {
                total_count: 101,
                incomplete_results: false,
                items: [
                  {
                    id: 555,
                    number: 101,
                    repository_url: 'https://api.github.com/repos/consent-org/service',
                    created_at: '2026-10-01T10:00:00Z',
                    updated_at: '2026-11-12T15:00:00Z',
                    user: { login: 'me' },
                    pull_request: { merged_at: '2026-11-12T15:00:00Z' },
                  },
                ],
              },
            };
          }
          if (q.includes('created:2026-11-13')) {
            return {
              status: 200,
              headers: {},
              data: { total_count: 1, incomplete_results: true, items: [] },
            };
          }
          return {
            status: 200,
            headers: {},
            data: { total_count: 0, incomplete_results: false, items: [] },
          };
        }
        return { status: 404, headers: {}, data: {} };
      }, budget),
    });

    const ctx = await resolveEffectiveProbeContext({ auth: baseAuth(), client, fs, budget });
    // PR created in Oct, merged in Nov, found on page 2 -> promoted to org-authorized
    const merged = await ctx.probe({
      id: 'pr.merged.authored:account:me:555',
      kind: 'pr.merged.authored',
      occurredAt: '2026-11-12T15:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-12T15:00:00Z',
    });
    expect(merged).toMatchObject({
      kind: 'promote',
      sourceClass: 'org-authorized',
      authorized: true,
    });

    // incomplete_results -> retryable (never permanent restricted)
    const inc = await ctx.probe({
      id: 'pr.created:account:me:777',
      kind: 'pr.created',
      occurredAt: '2026-11-13T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-13T10:00:00Z',
    });
    expect(inc?.kind).toBe('retryable');

    // Unsupported by-me kind -> restricted without inventing equivalence
    const byMe = await ctx.probe({
      id: 'issue.closed.by-me:account:me:888',
      kind: 'issue.closed.by-me',
      occurredAt: '2026-11-12T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-12T10:00:00Z',
    });
    expect(byMe).toEqual({ kind: 'restricted', reason: 'no-account-collector-for-kind' });
  });

  it('resumes past page-cap without returning permanent restricted, keeps absent reviews retryable, and rejects instant mismatches', async () => {
    const fs = createMemoryFs();
    const budget = createBudget({ rest: 100, graphql: 100 });
    let searchCalls = 0;
    const client = createGithubClient({
      transport: budgetedTransport(async (req) => {
        if (req.url === '/user/repos') return { status: 200, headers: {}, data: [] };
        if (req.url === '/search/issues') {
          searchCalls++;
          const q = String(req.params?.['q'] ?? '');
          if (q.includes('reviewed-by:')) {
            return {
              status: 200,
              headers: {},
              data: { total_count: 0, incomplete_results: false, items: [] },
            };
          }
          if (q.includes('is:issue')) {
            // > 20 stepSearchWindow calls: call 21 has item 999 (mismatched) and item 999000 (exact match)
            if (searchCalls <= 20) {
              return {
                status: 200,
                headers: {},
                data: {
                  total_count: 2050,
                  incomplete_results: false,
                  items: Array.from({ length: 100 }, (_, i) => ({
                    id: searchCalls * 1000 + i,
                    number: i + 1,
                    repository_url: 'https://api.github.com/repos/me/own-app',
                    created_at: '2026-11-15T10:00:00Z',
                    updated_at: '2026-11-15T10:00:00Z',
                    user: { login: 'me' },
                  })),
                },
              };
            }
            return {
              status: 200,
              headers: {},
              data: {
                total_count: 2,
                incomplete_results: false,
                items: [
                  {
                    id: 999,
                    number: 999,
                    repository_url: 'https://api.github.com/repos/me/own-app',
                    created_at: '2026-11-15T12:00:00Z',
                    updated_at: '2026-11-15T12:00:00Z',
                    user: { login: 'me' },
                  },
                  {
                    id: 999000,
                    number: 1000,
                    repository_url: 'https://api.github.com/repos/me/own-app',
                    created_at: '2026-11-15T10:00:00Z',
                    updated_at: '2026-11-15T10:00:00Z',
                    user: { login: 'me' },
                  },
                ],
              },
            };
          }
        }
        return { status: 404, headers: {}, data: {} };
      }, budget),
    });

    const ctx = await resolveEffectiveProbeContext({ auth: baseAuth(), client, fs, budget });

    // First call hits MAX_PAGES_PER_STEP (20) with non-null cursor -> retryable (never restricted!)
    const first = await ctx.probe({
      id: 'issue.created:account:me:999000',
      kind: 'issue.created',
      occurredAt: '2026-11-15T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    expect(first).toEqual({ kind: 'retryable', reason: 'collector-incomplete-or-budget' });

    // Second call resumes from cursor and finds item 999000 -> promoted!
    const second = await ctx.probe({
      id: 'issue.created:account:me:999000',
      kind: 'issue.created',
      occurredAt: '2026-11-15T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    expect(second).toMatchObject({
      kind: 'promote',
      sourceClass: 'own-personal',
      authorized: true,
    });
    expect(searchCalls).toBeGreaterThan(20);

    // Mismatched instant (10:00:00Z vs 12:00:00Z) -> retryable, never promoted
    const mismatch = await ctx.probe({
      id: 'issue.created:account:me:999',
      kind: 'issue.created',
      occurredAt: '2026-11-15T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    expect(mismatch).toEqual({
      kind: 'retryable',
      reason: 'provenance-identity-or-time-mismatch',
    });

    // Review absent in updated-window -> retryable (not permanent restricted)
    const rev = await ctx.probe({
      id: 'review.submitted:account:me:333',
      kind: 'review.submitted',
      occurredAt: '2026-11-15T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    expect(rev).toEqual({ kind: 'retryable', reason: 'review-updated-window-inconclusive' });
  });
});
