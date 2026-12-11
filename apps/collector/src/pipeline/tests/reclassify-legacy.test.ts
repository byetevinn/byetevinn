import { describe, expect, it } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { createBudget } from '../../collectors/types.js';
import { AuthorizationFileSchema } from '../../collectors/github/runtime-auth.js';
import { hashPolicyContext, reclassifyPersistedEvents } from '../reclassify-legacy.js';
import { createLiveProvenanceProbe } from '../reclassify-probe.js';

const NOW = '2026-12-10T12:00:00Z';
const LATER = '2026-12-10T12:05:00Z';

describe('reclassifyPersistedEvents & createLiveProvenanceProbe (F02)', () => {
  it('avoids starvation across restricted prefixes, retries transient failures, re-evaluates on policy change, and preserves tombstones/code/checkpoints', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, {
      owner: 'test',
      methodologyVersion: 'm1',
      now: () => Date.parse(NOW),
    });

    await store.commit({
      events: [
        {
          id: 'issue.created:account:me:001',
          kind: 'issue.created',
          occurredAt: '2026-11-01T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-01T10:00:00Z',
        },
        {
          id: 'issue.created:account:me:002',
          kind: 'issue.created',
          occurredAt: '2026-11-02T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-02T10:00:00Z',
        },
        {
          id: 'pr.created:account:me:003',
          kind: 'pr.created',
          occurredAt: '2026-11-03T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-03T10:00:00Z',
        },
        {
          id: 'pr.created:account:me:004',
          kind: 'pr.created',
          occurredAt: '2026-11-04T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-04T10:00:00Z',
        },
        {
          id: 'commit.authored:account:me:commit:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          kind: 'commit.authored',
          occurredAt: '2026-11-15T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'own-personal',
          sourceRef: 'own:1111',
          updatedAt: '2026-11-15T10:00:00Z',
          code: {
            rawAdded: 10,
            rawRemoved: 2,
            adjAdded: 8,
            adjRemoved: 2,
            filterVersion: 'cf2',
            methodologyVersion: 'm1',
          },
        },
      ],
      remove: [{ id: 'pr.created:account:me:999', occurredAt: '2026-11-01T00:00:00Z' }],
      checkpoints: [
        {
          collector: 'account-prs',
          sourceId: 'account:me',
          state: 'complete',
          cursor: null,
          window: null,
          coveredThrough: null,
          lastRunAt: NOW,
          lastSuccessAt: NOW,
          schemaVersion: 1,
          methodologyVersion: 'm1',
          gaps: [],
        },
      ],
    });

    let allow002 = false;
    let transient003 = true;
    const probe = async (ev: { id: string }) => {
      if (ev.id.endsWith(':001')) return { kind: 'restricted' as const, reason: 'private-3p' };
      if (ev.id.endsWith(':002')) {
        return allow002
          ? {
              kind: 'promote' as const,
              sourceClass: 'org-authorized' as const,
              sourceRef: 'org:abc',
              authorized: true as const,
              reason: 'org-now-authorized',
            }
          : { kind: 'restricted' as const, reason: 'org-not-authorized' };
      }
      if (ev.id.endsWith(':003')) {
        if (transient003) return { kind: 'retryable' as const, reason: 'rate-limited' };
        return {
          kind: 'promote' as const,
          sourceClass: 'third-party-public' as const,
          sourceRef: 'pub:xyz',
          authorized: true as const,
          reason: 'public-repo',
        };
      }
      return {
        kind: 'promote' as const,
        sourceClass: 'own-personal' as const,
        sourceRef: 'own:1111',
        authorized: true as const,
        reason: 'own-repo',
      };
    };

    const pHash1 = hashPolicyContext({ orgs: [] });

    // Run 1 (maxProbes=2): probes 001 and 002, both restricted -> cursor advances past 002 (no starvation!)
    const r1 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: NOW,
      policyHash: pHash1,
      maxProbes: 2,
    });
    expect(r1.probed).toBe(2);
    expect(r1.keptRestricted).toBe(2);
    expect(r1.pausedByLimit).toBe(true);
    expect(r1.completedPartitions).toEqual([]);

    // Run 2 (maxProbes=2): skips 001/002, probes 003 (retryable) and 004 (promoted) -> partition NOT completed
    const r2 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: NOW,
      policyHash: pHash1,
      maxProbes: 2,
    });
    expect(r2.probed).toBe(2);
    expect(r2.reclassified).toBe(1);
    expect(r2.retryablePending).toBe(1);
    expect(r2.completedPartitions).toEqual([]);

    // Run 3 (after backoff, transient cleared): retries 003 -> promotes and completes partition
    transient003 = false;
    const r3 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: LATER,
      policyHash: pHash1,
    });
    expect(r3.probed).toBe(1);
    expect(r3.reclassified).toBe(1);
    expect(r3.retryablePending).toBe(0);
    expect(r3.completedPartitions).toEqual(['2026-11']);

    // Run 4 (same policy): idempotent (0 probes)
    const r4 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: LATER,
      policyHash: pHash1,
    });
    expect(r4.probed).toBe(0);

    // Run 5 (policy changed: org now authorized): re-evaluates 001 (stays restricted) and 002 (promoted!)
    allow002 = true;
    const pHash2 = hashPolicyContext({ orgs: ['consent-org'] });
    const r5 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: LATER,
      policyHash: pHash2,
    });
    expect(r5.reclassified).toBe(1);
    expect(r5.keptRestricted).toBe(1);

    const events = await store.loadEvents();
    const byId = new Map(events.map((e) => [e.id, e]));
    expect(byId.get('issue.created:account:me:001')?.sourceClass).toBe('third-party');
    expect(byId.get('issue.created:account:me:002')?.sourceClass).toBe('org-authorized');
    expect(byId.get('pr.created:account:me:003')?.sourceClass).toBe('third-party-public');
    expect(byId.get('pr.created:account:me:004')?.sourceClass).toBe('own-personal');
    const commitEv = byId.get(
      'commit.authored:account:me:commit:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ) as { code?: { adjAdded: number } } | undefined;
    expect(commitEv?.code?.adjAdded).toBe(8);
    expect(await store.loadCheckpoint('account-prs', 'account:me')).not.toBeNull();
    await store.close();
  });

  it('createLiveProvenanceProbe resolves via targeted search using active authorization without inferring allowlist', async () => {
    const auth = AuthorizationFileSchema.parse({
      login: 'me',
      authorized: true,
      collect: ['account:me'],
      disclose: ['account:me'],
      baselines: {},
      purpose: 'public',
      discloseOwnPrivateAggregates: true,
      discloseAccountAggregates: true,
      authorizedOrgs: ['consent-org'],
    });
    const client = createGithubClient({
      transport: async (req) => {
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
                  repository_url: 'https://api.github.com/repos/me/private-app',
                  created_at: '2026-11-10T10:00:00Z',
                  updated_at: '2026-11-10T10:00:00Z',
                  user: { login: 'me' },
                  pull_request: { merged_at: '2026-11-10T11:00:00Z' },
                },
                {
                  id: 20,
                  number: 2,
                  repository_url: 'https://api.github.com/repos/other/secret-repo',
                  created_at: '2026-11-10T12:00:00Z',
                  updated_at: '2026-11-10T12:00:00Z',
                  user: { login: 'me' },
                  pull_request: { merged_at: null },
                },
              ],
            },
          };
        }
        if (req.url === '/repos/other/secret-repo') {
          return { status: 200, headers: {}, data: { private: true } };
        }
        return { status: 404, headers: {}, data: {} };
      },
    });
    const probe = createLiveProvenanceProbe({
      auth,
      client,
      inventory: [],
      budget: createBudget({ rest: 50, graphql: 50 }),
    });

    const own = await probe({
      id: 'pr.created:account:me:10',
      kind: 'pr.created',
      occurredAt: '2026-11-10T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-10T10:00:00Z',
    });
    expect(own).toMatchObject({ kind: 'promote', sourceClass: 'own-personal' });

    const priv3p = await probe({
      id: 'pr.created:account:me:20',
      kind: 'pr.created',
      occurredAt: '2026-11-10T12:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-10T12:00:00Z',
    });
    expect(priv3p?.kind).toBe('restricted');
  });
});
