import { describe, expect, it } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs, StateError } from '@byetevinn/storage';
import { createBudget } from '../../collectors/types.js';
import { AuthorizationFileSchema } from '../../collectors/github/runtime-auth.js';
import { resolveEffectiveProbeContext } from '../../pipeline/reclassify-probe.js';
import { readSourceQuarantine, syncSourceQuarantine } from '../source-policy.js';

const auth = AuthorizationFileSchema.parse({
  login: 'me',
  authorized: true,
  collect: ['account:me'],
  disclose: ['account:me'],
  baselines: {},
  purpose: 'public',
  discloseOwnPrivateAggregates: true,
  discloseAccountAggregates: true,
  authorizedOrgs: [],
});

describe('source-policy fail-closed quarantine validation (P0)', () => {
  it('returns empty array on legitimate initial absence and preserves valid entries', async () => {
    const fs = createMemoryFs();
    expect(await readSourceQuarantine(fs)).toEqual([]);
    const synced = await syncSourceQuarantine(fs, [
      {
        before: {
          id: '1',
          kind: 'pr.created',
          occurredAt: '2026-11-01T00:00:00Z',
          sourceId: 'account:me',
          updatedAt: '2026-11-01T00:00:00Z',
          sourceClass: 'third-party-public',
          sourceRef: 'pub:abc',
        },
        after: {
          id: '1',
          kind: 'pr.created',
          occurredAt: '2026-11-01T00:00:00Z',
          sourceId: 'account:me',
          updatedAt: '2026-11-02T00:00:00Z',
          sourceClass: 'third-party',
        },
      },
    ]);
    expect(synced).toEqual(['pub:abc']);
    expect(await readSourceQuarantine(fs)).toEqual(['pub:abc']);
  });

  it('fails closed on corrupt/malformed source-quarantine.json in read, sync, and probe', async () => {
    const client = createGithubClient({
      transport: async () => ({ status: 200, headers: {}, data: [] }),
    });
    for (const bad of ['{corrupt', '{}', '{"refs":[123]}', '{"refs":[""]}']) {
      const fs = createMemoryFs();
      await fs.writeAtomic('indexes/source-quarantine.json', bad);
      await expect(readSourceQuarantine(fs)).rejects.toThrow(StateError);
      await expect(syncSourceQuarantine(fs, [])).rejects.toThrow(StateError);
      await expect(
        resolveEffectiveProbeContext({
          auth,
          client,
          fs,
          budget: createBudget({ rest: 10, graphql: 10 }),
        }),
      ).rejects.toThrow(StateError);
    }
  });
});
