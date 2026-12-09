import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore, StateError } from '@byetevinn/storage';
import { buildDataset } from '@byetevinn/metrics';
import { CODE_FILTER_REVISION, CODE_FILTER_VERSION } from '../../collectors/github/filters.js';
import { QUEUE_PATH } from '../../pipeline/code-enrichment-queue.js';
import { loadPipelineDayState } from '../state-cache.js';

describe('F3: state-cache queue binding, fail-closed, and buildDataset parity', () => {
  const sha = 'a'.repeat(40);
  const sha2 = 'b'.repeat(40);
  const auth = { collect: new Set(['repo:1']), disclose: new Set(['repo:1']) };

  it('rebuilds cache when only code-enrichment queue changes and matches buildDataset parity', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, {
      owner: 't',
      methodologyVersion: 'm1',
      now: () => 1_700_000_000_000,
    });
    try {
      const ev1 = {
        id: `commit.authored:repo:1:${sha}`,
        kind: 'commit.authored' as const,
        occurredAt: '2026-03-01T15:00:00Z',
        updatedAt: '2026-03-01T15:00:00Z',
        sourceId: 'repo:1',
        code: {
          rawAdded: 100,
          rawRemoved: 10,
          adjAdded: 100,
          adjRemoved: 10,
          filterVersion: CODE_FILTER_VERSION,
          filterRevision: CODE_FILTER_REVISION,
          methodologyVersion: 'm1',
          languages: { TypeScript: 110 },
          unclassifiedLines: 0,
        },
      };
      const ev2 = {
        id: `commit.authored:repo:1:${sha2}`,
        kind: 'commit.authored' as const,
        occurredAt: '2026-03-01T16:00:00Z',
        updatedAt: '2026-03-01T16:00:00Z',
        sourceId: 'repo:1',
        code: {
          rawAdded: 20,
          rawRemoved: 5,
          adjAdded: 20,
          adjRemoved: 5,
          filterVersion: CODE_FILTER_VERSION,
          filterRevision: CODE_FILTER_REVISION,
          methodologyVersion: 'm1',
          languages: { TypeScript: 25 },
          unclassifiedLines: 0,
        },
      };
      await store.commit({ events: [ev1, ev2] });

      // 1. Initial build (no queue file -> legitimate absence)
      const r1 = await loadPipelineDayState(
        fs,
        store,
        { authorization: auth, authorized: true, methodologyVersion: 'm1' },
        store.manifest().generation,
        [],
      );
      expect(r1.rebuilt).toBe(true);
      expect(r1.state.get('2026-03-01')?.code.adjAdded).toBe(120);

      // 2. Cache hit when nothing changed
      const r2 = await loadPipelineDayState(
        fs,
        store,
        { authorization: auth, authorized: true, methodologyVersion: 'm1' },
        store.manifest().generation,
        [],
      );
      expect(r2.rebuilt).toBe(false);

      // 3. Queue-only update (mark sha as merge-excluded without any event delta)
      await fs.writeAtomic(
        QUEUE_PATH,
        JSON.stringify({
          version: 2,
          filterVersion: CODE_FILTER_VERSION,
          filterRevision: CODE_FILTER_REVISION,
          methodologyVersion: 'm1',
          gaps: {
            [sha]: {
              status: 'merge-excluded',
              reason: 'merge-commit-excluded',
              attempts: 1,
              nextRetryAt: '2026-03-01T16:00:00Z',
              updatedAt: '2026-03-01T16:00:00Z',
            },
          },
        }),
      );
      const r3 = await loadPipelineDayState(
        fs,
        store,
        { authorization: auth, authorized: true, methodologyVersion: 'm1' },
        store.manifest().generation,
        [],
      );
      expect(r3.rebuilt).toBe(true);
      expect(r3.state.get('2026-03-01')?.commits).toBe(2);
      expect(r3.state.get('2026-03-01')?.commitsCodeExcluded).toBe(1);
      expect(r3.state.get('2026-03-01')?.code.adjAdded).toBe(20);

      // 4. Parity with buildDataset using identical aggregateOptions
      const built = buildDataset({
        events: [ev1, ev2],
        disclosed: auth.disclose,
        coverage: [{ source: 'commits', status: 'complete', from: '2026-03-01', to: '2026-03-01' }],
        generatedAt: '2026-03-02T15:00:00Z',
        methodologyVersion: 'm1',
        sync: {
          state: 'ok',
          lastAttemptAt: '2026-03-02T15:00:00Z',
          lastPartialSyncAt: null,
          lastFullSyncAt: '2026-03-02T15:00:00Z',
          lastChangeAt: null,
          lastFullReconcileAt: null,
        },
        languages: [],
        aggregateOptions: {
          codeFilterVersion: CODE_FILTER_VERSION,
          codeFilterRevision: CODE_FILTER_REVISION,
          methodologyVersion: 'm1',
          excludedMergeShas: new Set([sha]),
        },
      });
      expect(JSON.stringify([...built.state.entries()])).toBe(
        JSON.stringify([...r3.state.entries()]),
      );

      // 5. Corrupt queue fails closed
      await fs.writeAtomic(QUEUE_PATH, '{not-json');
      await expect(
        loadPipelineDayState(
          fs,
          store,
          { authorization: auth, authorized: true, methodologyVersion: 'm1' },
          store.manifest().generation,
          [],
        ),
      ).rejects.toThrow(StateError);
    } finally {
      await store.close();
    }
  });
});
