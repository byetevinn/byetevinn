import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { reclassifyPersistedEvents } from '../reclassify-legacy.js';

const NOW = '2026-12-10T12:00:00Z';

describe('reclassifyPersistedEvents (F02)', () => {
  it('reclassifies eligible legacy third-party events resumptively and idempotently while keeping unauthorized/private third-party fail-closed', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, {
      owner: 'test',
      methodologyVersion: 'm1',
      now: () => Date.parse(NOW),
    });

    await store.commit({
      events: [
        {
          id: 'pr.created:account:me:101',
          kind: 'pr.created',
          occurredAt: '2026-10-10T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-10-10T10:00:00Z',
        },
        {
          id: 'pr.created:account:me:201',
          kind: 'pr.created',
          occurredAt: '2026-11-10T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-10T10:00:00Z',
        },
        {
          id: 'issue.created:account:me:202',
          kind: 'issue.created',
          occurredAt: '2026-11-12T10:00:00Z',
          sourceId: 'account:me',
          sourceClass: 'third-party',
          updatedAt: '2026-11-12T10:00:00Z',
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

    const probe = async (ev: { id: string }) => {
      if (ev.id.endsWith(':101')) {
        return {
          sourceClass: 'own-personal' as const,
          sourceRef: 'own:1111',
          authorized: true,
          reason: 'api-owner-verified',
        };
      }
      if (ev.id.endsWith(':201')) {
        return {
          sourceClass: 'third-party-public' as const,
          sourceRef: 'pub:2222',
          authorized: true,
          reason: 'api-public-repo-verified',
        };
      }
      // :202 is private third-party (stays third-party, unauthorized)
      return {
        sourceClass: 'third-party' as const,
        authorized: false,
        reason: 'private-third-party',
      };
    };

    // Dry-run makes zero writes
    const dry = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: NOW,
      dryRun: true,
    });
    expect(dry.reclassified).toBe(2);
    expect(dry.keptRestricted).toBe(1);
    expect(await fs.read('indexes/reclassify-progress.json')).toBeNull();

    // First resumable run with maxProbes: 2 (finishes 2026-10, pauses mid 2026-11)
    const r1 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: NOW,
      maxProbes: 2,
    });
    expect(r1.pausedByLimit).toBe(true);
    expect(r1.completedPartitions).toEqual(['2026-10']);

    // Second run resumes from 2026-11 without re-probing 2026-10
    const r2 = await reclassifyPersistedEvents({
      store,
      probe,
      nowIso: NOW,
      maxProbes: 10,
    });
    expect(r2.pausedByLimit).toBe(false);
    expect(r2.completedPartitions).toEqual(['2026-10', '2026-11']);

    // Third run is completely idempotent (0 probes, 0 changes)
    const r3 = await reclassifyPersistedEvents({ store, probe, nowIso: NOW });
    expect(r3.probed).toBe(0);
    expect(r3.reclassified).toBe(0);

    const events = await store.loadEvents();
    const byId = new Map(events.map((e) => [e.id, e]));
    expect(byId.get('pr.created:account:me:101')?.sourceClass).toBe('own-personal');
    expect(byId.get('pr.created:account:me:201')?.sourceClass).toBe('third-party-public');
    expect(byId.get('issue.created:account:me:202')?.sourceClass).toBe('third-party');
    const commitEv = byId.get(
      'commit.authored:account:me:commit:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    ) as { code?: { adjAdded: number } } | undefined;
    expect(commitEv?.code?.adjAdded).toBe(8);
    expect(await store.loadCheckpoint('account-prs', 'account:me')).not.toBeNull();
    await store.close();
  });
});
