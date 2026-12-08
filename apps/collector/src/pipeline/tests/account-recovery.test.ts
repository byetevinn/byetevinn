import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStateFs, openStore } from '@byetevinn/storage';
import { createBudget, type Collector } from '../../collectors/types.js';
import { nextRecoveryWindow, recoverAccountSources } from '../account-recovery.js';
import type { RunCtx } from '../runner.js';

describe('account-recovery', () => {
  it('progresses recovery windows in order 7d -> 30d -> 90d -> 365d -> historical', () => {
    const now = Date.parse('2026-12-08T12:00:00Z');
    const minHist = '2024-06-01T00:00:00Z';
    const w1 = nextRecoveryWindow(now, null, minHist);
    expect(w1).toEqual({ from: '2026-12-01T12:00:00Z', to: '2026-12-08T12:00:00Z' });
    const w2 = nextRecoveryWindow(now, w1!.from, minHist);
    expect(w2).toEqual({ from: '2026-11-08T12:00:00Z', to: '2026-12-01T12:00:00Z' });
    const w3 = nextRecoveryWindow(now, w2!.from, minHist);
    expect(w3).toEqual({ from: '2026-09-09T12:00:00Z', to: '2026-11-08T12:00:00Z' });
    const w4 = nextRecoveryWindow(now, w3!.from, minHist);
    expect(w4).toEqual({ from: '2025-12-08T12:00:00Z', to: '2026-09-09T12:00:00Z' });
    const w5 = nextRecoveryWindow(now, w4!.from, minHist);
    expect(w5).toEqual({ from: '2024-12-08T12:00:00Z', to: '2025-12-08T12:00:00Z' });
    const w6 = nextRecoveryWindow(now, w5!.from, minHist);
    expect(w6).toEqual({ from: minHist, to: '2024-12-08T12:00:00Z' });
    expect(nextRecoveryWindow(now, w6!.from, minHist)).toBeNull();
  });

  it('resumes across budget exhaustion, never tombstones, avoids 30d loops, and re-runs on policy change', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-'));
    try {
      const nowMs = Date.parse('2026-12-08T12:00:00Z');
      const now = () => nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });

      // Seed legacy unset events in 7d and 200d ago
      await store.commit({
        events: [
          {
            id: 'ev-recent',
            kind: 'commit.authored',
            occurredAt: '2026-12-05T10:00:00Z',
            updatedAt: '2026-12-05T10:00:00Z',
            sourceId: 'account:byetevinn',
          },
          {
            id: 'ev-old',
            kind: 'commit.authored',
            occurredAt: '2026-05-01T10:00:00Z',
            updatedAt: '2026-05-01T10:00:00Z',
            sourceId: 'account:byetevinn',
          },
        ],
        checkpoints: [],
      });

      const seenWindows: Array<{ from: string; to: string; cursor: string | null }> = [];
      let visibility: 'third-party-public' | 'third-party' = 'third-party-public';
      const collector: Collector = {
        name: 'account-commits',
        kind: 'commits',
        kinds: ['commit.authored'],
        authoritativeDelete: false,
        async collect(req) {
          seenWindows.push({ from: req.window.from, to: req.window.to, cursor: req.cursor });
          req.budget.spend(1);
          const ev =
            req.window.from <= '2026-12-05T10:00:00Z' && req.window.to >= '2026-12-05T10:00:00Z'
              ? [
                  {
                    id: 'ev-recent',
                    kind: 'commit.authored' as const,
                    occurredAt: '2026-12-05T10:00:00Z',
                    updatedAt: '2026-12-05T10:00:00Z',
                    sourceId: 'account:byetevinn',
                    sourceClass: 'own-personal' as const,
                    sourceRef: 'own:abc',
                  },
                ]
              : req.window.from <= '2026-05-01T10:00:00Z' && req.window.to >= '2026-05-01T10:00:00Z'
                ? [
                    {
                      id: 'ev-old',
                      kind: 'commit.authored' as const,
                      occurredAt: '2026-05-01T10:00:00Z',
                      updatedAt: '2026-05-01T10:00:00Z',
                      sourceId: 'account:byetevinn',
                      sourceClass: visibility,
                      sourceRef: 'pub:oldrepo',
                    },
                  ]
                : [];
          return { events: ev, remove: [], gaps: [], cursor: null };
        },
      };

      const sources = [{ id: 'account:byetevinn', kinds: ['commits'] as const }];
      const policy1 = { allowOwnPersonal: true, allowThirdPartyPublic: true };

      // Run 1: budget 2 covers 7d and 30d, pauses before 90d
      const ctx1: RunCtx = { store, budget: createBudget(2), now, methodologyVersion: '1' };
      const r1 = await recoverAccountSources(fs, ctx1, [collector], sources, policy1);
      expect(r1.ran).toBe(true);
      expect(seenWindows.length).toBe(2);
      const cp1 = await store.loadCheckpoint('account-commits:recover', 'account:byetevinn');
      expect(cp1?.state).toBe('running');

      // Run 2: budget 5 resumes at 90d -> 365d and completes
      const ctx2: RunCtx = { store, budget: createBudget(5), now, methodologyVersion: '1' };
      const r2 = await recoverAccountSources(fs, ctx2, [collector], sources, policy1);
      expect(r2.ran).toBe(true);
      expect(seenWindows.length).toBe(4);
      const cp2 = await store.loadCheckpoint('account-commits:recover', 'account:byetevinn');
      expect(cp2?.state).toBe('complete');

      // Run 3: same policy + no legacy -> zero requests (no 30d loop!)
      const ctx3: RunCtx = { store, budget: createBudget(5), now, methodologyVersion: '1' };
      const r3 = await recoverAccountSources(fs, ctx3, [collector], sources, policy1);
      expect(r3.ran).toBe(false);
      expect(seenWindows.length).toBe(4);

      // Run 4: policy change triggers revalidation and updates old event without tombstone
      visibility = 'third-party';
      const policy2 = {
        allowOwnPersonal: true,
        allowThirdPartyPublic: true,
        allowAuthorizedOrgs: true,
        allowedOrgRefs: ['org:1'],
      };
      const ctx4: RunCtx = { store, budget: createBudget(10), now, methodologyVersion: '1' };
      const r4 = await recoverAccountSources(fs, ctx4, [collector], sources, policy2);
      expect(r4.ran).toBe(true);
      const stored = await store.loadEvents({});
      expect(stored.length).toBe(2);
      expect(stored.find((e) => e.id === 'ev-old')?.['sourceClass']).toBe('third-party');

      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
