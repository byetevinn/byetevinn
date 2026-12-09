import { describe, expect, it } from 'vitest';
import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import { createMemoryFs, openStore, StateError } from '@byetevinn/storage';
import { CODE_FILTER_REVISION } from '../../collectors/github/filters.js';
import { createBudget } from '../../collectors/types.js';
import { enrichStoredCommitCodeStats } from '../code-enrichment.js';
import { QUEUE_PATH } from '../code-enrichment-queue.js';

function mkCommitEvent(sha: string): NormalizedEvent {
  return {
    id: `commit.authored:global:${sha}`,
    kind: 'commit.authored',
    occurredAt: '2026-06-15T12:00:00Z',
    sourceId: 'account:me',
    sourceClass: 'own-personal',
    sourceRef: 'own:1234',
    updatedAt: '2026-06-15T12:00:00Z',
  };
}

describe('durable code-enrichment queue (F3 / F3b)', () => {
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

  it('F3b: checkpoints gaps atomically at batchSize even with zero successes and resumes cleanly', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { methodologyVersion: 'v1', owner: 'me' });
    const shas = ['a'.repeat(40), 'b'.repeat(40), 'c'.repeat(40)];
    await store.commit({ events: shas.map((s) => mkCommitEvent(s)) });
    let calls = 0;
    const client = {
      async rest() {
        throw new GithubError('not-found', 404, '404');
      },
    } as unknown as GithubClient;
    await expect(
      enrichStoredCommitCodeStats({
        store,
        fs,
        methodologyVersion: 'v1',
        nowIso: '2026-12-09T15:00:00Z',
        batchSize: 2,
        client,
        resolveRepoFullName: async () => {
          if (++calls === 3) throw new Error('process-interrupted');
          return 'me/app';
        },
      }),
    ).rejects.toThrow('process-interrupted');
    const q = JSON.parse((await fs.read(QUEUE_PATH))!) as {
      gaps: Record<string, { attempts: number }>;
    };
    expect(Object.keys(q.gaps)).toEqual([shas[0], shas[1]]);
    const r2 = await enrichStoredCommitCodeStats({
      store,
      fs,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T15:00:05Z',
      batchSize: 2,
      client,
      resolveRepoFullName: async () => 'me/app',
    });
    expect(r2.apiCalls).toBe(1);
    expect(r2.gapsRecorded).toBe(1);
  });

  it('F3c: propagates Store.commit failure during gap checkpoint without masking as api-error and resumes from last persisted state', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { methodologyVersion: 'v1', owner: 'me' });
    const shas = ['d'.repeat(40), 'e'.repeat(40)];
    await store.commit({ events: shas.map((s) => mkCommitEvent(s)) });

    const origCommit = store.commit.bind(store);
    let failNextCommit = true;
    store.commit = async (input) => {
      if (failNextCommit) {
        failNextCommit = false;
        throw new Error('disk-io-failure');
      }
      return origCommit(input);
    };

    const client = {
      async rest() {
        throw new GithubError('not-found', 404, '404');
      },
    } as unknown as GithubClient;

    await expect(
      enrichStoredCommitCodeStats({
        store,
        fs,
        methodologyVersion: 'v1',
        nowIso: '2026-12-09T15:00:00Z',
        batchSize: 1,
        client,
        resolveRepoFullName: async () => 'me/app',
      }),
    ).rejects.toThrow('disk-io-failure');

    // No partial gap was persisted when commit failed; resuming processes both SHAs cleanly once.
    expect(await fs.read(QUEUE_PATH)).toBeNull();
    const resumed = await enrichStoredCommitCodeStats({
      store,
      fs,
      methodologyVersion: 'v1',
      nowIso: '2026-12-09T15:00:05Z',
      batchSize: 1,
      client,
      resolveRepoFullName: async () => 'me/app',
    });
    expect(resumed.apiCalls).toBe(2);
    expect(resumed.gapsRecorded).toBe(2);
    const q = JSON.parse((await fs.read(QUEUE_PATH))!) as {
      gaps: Record<string, { attempts: number; reason: string }>;
    };
    expect(q.gaps[shas[0]!]?.attempts).toBe(1);
    expect(q.gaps[shas[0]!]?.reason).toBe('diff-unavailable');
    expect(q.gaps[shas[1]!]?.attempts).toBe(1);
  });
});
