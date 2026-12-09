import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStateFs, openStore } from '@byetevinn/storage';
import { createBudget, type Collector } from '../../collectors/types.js';
import { bandWindowAt, nextRecoveryWindow, recoverAccountSources } from '../account-recovery.js';
import { loadCheckpoints } from '../collect-sources.js';
import { coverageFrom } from '../coverage.js';
import type { RunCtx } from '../runner.js';

describe('account-recovery (Marco 1)', () => {
  it('computes contiguous recovery bands 7d -> 30d -> 90d -> 365d -> historical with immutable anchor', () => {
    const anchor = Date.parse('2026-12-08T12:00:00Z');
    const minHist = '2024-06-01T00:00:00Z';
    const w0 = bandWindowAt(anchor, 0, minHist);
    expect(w0).toEqual({ from: '2026-12-01T12:00:00Z', to: '2026-12-08T12:00:00Z' });
    const w1 = nextRecoveryWindow(anchor, w0!.from, minHist);
    expect(w1).toEqual({ from: '2026-11-08T12:00:00Z', to: '2026-12-01T12:00:00Z' });
    const w2 = nextRecoveryWindow(anchor, w1!.from, minHist);
    expect(w2).toEqual({ from: '2026-09-09T12:00:00Z', to: '2026-11-08T12:00:00Z' });
    const w3 = nextRecoveryWindow(anchor, w2!.from, minHist);
    expect(w3).toEqual({ from: '2025-12-08T12:00:00Z', to: '2026-09-09T12:00:00Z' });
    const w4 = nextRecoveryWindow(anchor, w3!.from, minHist);
    expect(w4).toEqual({ from: '2024-12-08T12:00:00Z', to: '2025-12-08T12:00:00Z' });
    const w5 = nextRecoveryWindow(anchor, w4!.from, minHist);
    expect(w5).toEqual({ from: minHist, to: '2024-12-08T12:00:00Z' });
    expect(nextRecoveryWindow(anchor, w5!.from, minHist)).toBeNull();
  });

  it('preserves immutable anchor across clock advances, resumes cursors, and propagates gaps', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-m1-'));
    try {
      let nowMs = Date.parse('2026-12-08T12:00:00Z');
      const now = () => nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });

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

      const seen: Array<{ from: string; to: string; cursor: string | null }> = [];
      let injectGap = false;
      let injectNoProgress = false;
      const collector: Collector = {
        name: 'account-commits',
        kind: 'commits',
        kinds: ['commit.authored'],
        authoritativeDelete: false,
        async collect(req) {
          seen.push({ from: req.window.from, to: req.window.to, cursor: req.cursor });
          req.budget.spend(1);
          if (injectNoProgress) {
            return { events: [], remove: [], gaps: [], cursor: req.cursor ?? 'stuck-p1' };
          }
          if (injectGap) {
            return {
              events: [],
              remove: [],
              gaps: [{ from: req.window.from, to: req.window.to, reason: 'search-limit' }],
              cursor: null,
            };
          }
          if (req.window.from === '2026-12-01T12:00:00Z' && req.cursor === null) {
            return { events: [], remove: [], gaps: [], cursor: 'p2', pausedByBudget: true };
          }
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };

      const sources = [{ id: 'account:byetevinn', kinds: ['commits'] as const }];
      const policy = { allowOwnPersonal: true, allowThirdPartyPublic: true };

      // Step 1: pauses at cursor 'p2' on band 0 (7d)
      const r1 = await recoverAccountSources(
        fs,
        { store, budget: createBudget(21), now, methodologyVersion: '1' },
        [collector],
        sources,
        policy,
        1,
        20,
      );
      expect(r1.ran).toBe(true);
      expect(seen[0]).toEqual({
        from: '2026-12-01T12:00:00Z',
        to: '2026-12-08T12:00:00Z',
        cursor: null,
      });

      // Advance clock by 6 hours: campaign anchor remains immutable and resumes cursor 'p2' on same window
      nowMs += 6 * 3_600_000;
      const r2 = await recoverAccountSources(
        fs,
        { store, budget: createBudget(25), now, methodologyVersion: '1' },
        [collector],
        sources,
        policy,
        1,
        20,
      );
      expect(r2.ran).toBe(true);
      expect(seen[1]).toEqual({
        from: '2026-12-01T12:00:00Z',
        to: '2026-12-08T12:00:00Z',
        cursor: 'p2',
      });

      // Coverage includes :recover completed interval [2026-12-01 .. 2026-12-08]
      const cps = await loadCheckpoints(store, [collector], sources);
      const cov = coverageFrom(
        ['commits'],
        [collector],
        sources,
        new Set(['account:byetevinn']),
        cps,
      );
      expect(cov[0]).toEqual({
        source: 'commits',
        status: 'complete',
        from: '2026-12-01',
        to: '2026-12-08',
      });

      // Step 3: inject Search gap on band 1 (30d) -> gap is preserved and coverage becomes partial
      injectGap = true;
      const r3 = await recoverAccountSources(
        fs,
        { store, budget: createBudget(25), now, methodologyVersion: '1' },
        [collector],
        sources,
        policy,
        1,
        20,
      );
      expect(r3.gaps).toEqual([
        { from: '2026-11-08T12:00:00Z', to: '2026-12-01T12:00:00Z', reason: 'search-limit' },
      ]);
      const cpsGap = await loadCheckpoints(store, [collector], sources);
      const covGap = coverageFrom(
        ['commits'],
        [collector],
        sources,
        new Set(['account:byetevinn']),
        cpsGap,
      );
      expect(covGap[0]?.status).toBe('partial');

      // Step 4: stagnant cursor triggers no-progress gap and advances without infinite loop
      injectGap = false;
      injectNoProgress = true;
      const ctx4: RunCtx = { store, budget: createBudget(30), now, methodologyVersion: '1' };
      await recoverAccountSources(fs, ctx4, [collector], sources, policy, 1, 20);
      const r5 = await recoverAccountSources(fs, ctx4, [collector], sources, policy, 1, 20);
      expect(r5.gaps.some((g) => g.reason === 'no-progress')).toBe(true);

      // Events in store were never tombstoned
      expect((await store.loadEvents({})).length).toBe(2);

      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('bisects no-progress windows adaptively and retries transient errors atomically until complete', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-bisect-'));
    try {
      const nowMs = Date.parse('2026-12-08T03:00:00Z');
      let curMs = nowMs;
      const now = () => curMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });

      const calls: Array<{ from: string; to: string }> = [];
      let transientOnce = true;
      const collector: Collector = {
        name: 'account-commits',
        kind: 'commits',
        kinds: ['commit.authored'],
        authoritativeDelete: false,
        async collect(req) {
          calls.push({ from: req.window.from, to: req.window.to });
          req.budget.spend(1);
          // Band 0 (7d) hits no-progress on full window, succeeds when bisected
          if (
            req.window.from === '2026-12-01T03:00:00Z' &&
            req.window.to === '2026-12-08T03:00:00Z'
          ) {
            return { events: [], remove: [], gaps: [], cursor: req.cursor ?? 'stuck' };
          }
          // Transient error once on first bisected half
          if (transientOnce && req.window.from === '2026-12-01T03:00:00Z') {
            transientOnce = false;
            return {
              events: [],
              remove: [],
              gaps: [{ from: req.window.from, to: req.window.to, reason: 'rate-limited' }],
              cursor: null,
            };
          }
          return {
            events: [
              {
                id: `commit.authored:account:byetevinn:${calls.length}`,
                kind: 'commit.authored',
                occurredAt: req.window.from,
                sourceId: 'account:byetevinn',
                sourceClass: 'own-personal',
                updatedAt: req.window.from,
              },
            ],
            remove: [],
            gaps: [],
            cursor: null,
          };
        },
      };

      const sources = [{ id: 'account:byetevinn', kinds: ['commits'] as const }];
      const policy = { allowOwnPersonal: true };
      const ctx: RunCtx = { store, budget: createBudget(50), now, methodologyVersion: '1' };

      // Run with floor = 2026-12-01 so only band 0 exists; step enough rounds to resolve bisected halves + retry
      await recoverAccountSources(
        fs,
        ctx,
        [collector],
        sources,
        policy,
        10,
        5,
        '2026-12-01T03:00:00Z',
      );
      curMs += 60_000;
      await recoverAccountSources(
        fs,
        ctx,
        [collector],
        sources,
        policy,
        5,
        5,
        '2026-12-01T03:00:00Z',
      );
      const cps = await loadCheckpoints(store, [collector], sources);
      const cp = cps.find((c) => c.collector === 'account-commits:recover');
      expect(cp?.state).toBe('complete');
      expect(cp?.gaps).toEqual([]);
      expect((await store.loadEvents({})).length).toBe(5);

      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('does not misclassify pausedByBudget with unchanged cursor as no-progress', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-pause-'));
    try {
      const nowMs = Date.parse('2026-12-08T03:00:00Z');
      const now = () => nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });
      let pausedOnce = true;
      const collector: Collector = {
        name: 'account-prs',
        kind: 'prs',
        kinds: ['pr.created'],
        authoritativeDelete: false,
        async collect(req) {
          req.budget.spend(1);
          if (pausedOnce) {
            pausedOnce = false;
            return {
              events: [],
              remove: [],
              gaps: [],
              cursor: req.cursor ?? 'p1',
              pausedByBudget: true,
            };
          }
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };
      const sources = [{ id: 'account:byetevinn', kinds: ['prs'] as const }];
      const ctx: RunCtx = { store, budget: createBudget(50), now, methodologyVersion: '1' };
      const res = await recoverAccountSources(
        fs,
        ctx,
        [collector],
        sources,
        { allowOwnPersonal: true },
        6,
        5,
        '2026-12-01T03:00:00Z',
      );
      expect(res.gaps).toEqual([]);
      const cps = await loadCheckpoints(store, [collector], sources);
      expect(cps[0]?.state).toBe('complete');
      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
