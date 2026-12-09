import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GithubError } from '@byetevinn/github-client';
import { openStateFs, openStore } from '@byetevinn/storage';
import { createBudget, type Collector } from '../../collectors/types.js';
import { recoverAccountSources } from '../account-recovery.js';
import { parseCampaign, reopenExhaustedGaps } from '../recovery-queue.js';

describe('recovery-queue (F01)', () => {
  it('persists retry attempts/backoff across restarts, respects Retry-After, and never drops bisected subwindows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-f01-'));
    try {
      let nowMs = Date.parse('2026-12-08T03:00:00Z');
      const now = () => nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });

      const commitCalls: string[] = [];
      const prCalls: string[] = [];
      const commitCol: Collector = {
        name: 'account-commits',
        kind: 'commits',
        kinds: ['commit.authored'],
        authoritativeDelete: false,
        async collect(req) {
          commitCalls.push(`${req.window.from}..${req.window.to}@${req.cursor}`);
          req.budget.spend(1);
          if (req.cursor === null) {
            throw new GithubError('rate-limited', 429, 'limit', { retryAfterSec: 45 });
          }
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };
      const prCol: Collector = {
        name: 'account-prs',
        kind: 'prs',
        kinds: ['pr.created'],
        authoritativeDelete: false,
        async collect(req) {
          prCalls.push(req.window.from);
          req.budget.spend(1);
          if (
            req.window.from === '2026-12-01T03:00:00Z' &&
            req.window.to === '2026-12-08T03:00:00Z'
          ) {
            return {
              events: [],
              remove: [],
              gaps: [{ from: req.window.from, to: req.window.to, reason: 'search-limit' }],
              cursor: null,
            };
          }
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };

      const sources = [{ id: 'account:byetevinn', kinds: ['commits', 'prs'] as const }];
      const policy = { allowOwnPersonal: true };

      // Round 1: commits fails with 45s Retry-After; prs bisects band 0
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now, methodologyVersion: '1' },
        [commitCol, prCol],
        sources,
        policy,
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const camp1 = parseCampaign(
        await fs.read('indexes/recovery/account-commits__account_byetevinn.json'),
      );
      expect(camp1?.pendingWindows?.[0]?.attempts).toBe(1);
      expect(camp1?.pendingWindows?.[0]?.nextEligibleAt).toBe('2026-12-08T03:00:45Z');

      // Before nextEligibleAt (+10s): pending commit window is skipped without blocking prs or band 1
      nowMs += 10_000;
      const callsBeforeSkip = commitCalls.length;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now, methodologyVersion: '1' },
        [commitCol, prCol],
        sources,
        policy,
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      expect(commitCalls[callsBeforeSkip]).toContain('2026-11-08T03:00:00Z');
      expect(prCalls.some((f) => f === '2026-12-01T03:00:00Z')).toBe(true);

      // Exhaust retries across invocations -> marked exhausted: true in openGaps
      nowMs += 120_000;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(100), now, methodologyVersion: '1' },
        [commitCol],
        sources,
        policy,
        10,
        5,
        '2026-12-01T03:00:00Z',
      );
      nowMs += 1_000_000;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(100), now, methodologyVersion: '1' },
        [commitCol],
        sources,
        policy,
        10,
        5,
        '2026-12-01T03:00:00Z',
      );
      const campExh = parseCampaign(
        await fs.read('indexes/recovery/account-commits__account_byetevinn.json'),
      );
      expect(campExh?.openGaps.every((g) => g.exhausted === true)).toBe(true);

      // Restart after exhaustion: promoteRetryableGaps does NOT reset attempts=0
      const callsAtExhausted = commitCalls.length;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(100), now, methodologyVersion: '1' },
        [commitCol],
        sources,
        policy,
        5,
        5,
        '2026-12-01T03:00:00Z',
      );
      expect(commitCalls.length).toBe(callsAtExhausted);

      // Deliberate reopen re-queues exhausted gaps; corrupt queue fails closed
      expect(reopenExhaustedGaps(campExh!)).toBeGreaterThan(0);
      expect(campExh?.pendingWindows?.length).toBeGreaterThan(0);
      expect(() => parseCampaign('{corrupt')).toThrow(/unreadable|STATE_CORRUPT/i);

      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('preserves cursor on catch and does not count pausedByBudget as a retry attempt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-f01-cursor-'));
    try {
      let nowMs = Date.parse('2026-12-08T03:00:00Z');
      const now = () => nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, { owner: 'byetevinn', methodologyVersion: '1', now });

      const seenCursors: Array<string | null> = [];
      let step = 0;
      const col: Collector = {
        name: 'account-issues',
        kind: 'issues',
        kinds: ['issue.created'],
        authoritativeDelete: false,
        async collect(req) {
          seenCursors.push(req.cursor);
          req.budget.spend(1);
          step++;
          if (step === 1) {
            return { events: [], remove: [], gaps: [], cursor: 'page-2', pausedByBudget: true };
          }
          if (step === 2) {
            throw new GithubError('rate-limited', 429, 'limit', { retryAfterSec: 10 });
          }
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };
      const sources = [{ id: 'account:byetevinn', kinds: ['issues'] as const }];
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const afterPause = parseCampaign(
        await fs.read('indexes/recovery/account-issues__account_byetevinn.json'),
      );
      expect(afterPause?.cursor).toBe('page-2');
      expect(afterPause?.pendingWindows ?? []).toHaveLength(0);

      // Step 2: throws rate-limited while at cursor 'page-2' -> pendingWindow preserves 'page-2'
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const afterCatch = parseCampaign(
        await fs.read('indexes/recovery/account-issues__account_byetevinn.json'),
      );
      expect(afterCatch?.pendingWindows?.[0]?.cursor).toBe('page-2');
      expect(afterCatch?.pendingWindows?.[0]?.attempts).toBe(1);

      // Step 3: after backoff, resumes with 'page-2'
      nowMs += 60_000;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      expect(seenCursors).toEqual([null, 'page-2', 'page-2']);
      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('respects Retry-After and resetEpochSec > 15m cap as floor without clamping, and caps only local exp (P1)', async () => {
    const { computeBackoffMs, DEFAULT_MAX_BACKOFF_MS, extractRetryHintMs } =
      await import('../recovery-queue.js');
    const nowMs = Date.parse('2026-12-08T03:00:00Z');

    // No hint -> local exponential capped at DEFAULT_MAX_BACKOFF_MS (15m)
    expect(computeBackoffMs(0)).toBe(30_000);
    expect(computeBackoffMs(10)).toBe(DEFAULT_MAX_BACKOFF_MS);

    // Hint > 15m cap -> respected as floor (not clamped)
    const err30m = new GithubError('rate-limited', 429, 'limit', { retryAfterSec: 1800 });
    expect(extractRetryHintMs(err30m, nowMs)).toBe(1_800_000);
    expect(computeBackoffMs(0, extractRetryHintMs(err30m, nowMs))).toBe(1_800_000);

    // Both hints present -> uses the larger valid hint
    const errBoth = new GithubError('rate-limited', 403, 'limit', {
      retryAfterSec: 600,
      resetEpochSec: Math.floor(nowMs / 1000) + 2400,
    });
    expect(extractRetryHintMs(errBoth, nowMs)).toBe(2_400_000);

    // Persisted nextEligibleAt > 15m across restart
    const dir = mkdtempSync(join(tmpdir(), 'bv-recover-p1-'));
    try {
      let curMs = nowMs;
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      const store = await openStore(fs, {
        owner: 'byetevinn',
        methodologyVersion: '1',
        now: () => curMs,
      });
      let calls = 0;
      const col: Collector = {
        name: 'account-commits',
        kind: 'commits',
        kinds: ['commit.authored'],
        authoritativeDelete: false,
        async collect(req) {
          calls++;
          req.budget.spend(1);
          if (calls === 1) throw err30m;
          return { events: [], remove: [], gaps: [], cursor: null };
        },
      };
      const sources = [{ id: 'account:byetevinn', kinds: ['commits'] as const }];
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now: () => curMs, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const camp = parseCampaign(
        await fs.read('indexes/recovery/account-commits__account_byetevinn.json'),
      );
      expect(camp?.pendingWindows?.[0]?.nextEligibleAt).toBe('2026-12-08T03:30:00Z');

      // Restart at +20m (still before +30m): band 0 is NOT retried early
      curMs += 1_200_000;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now: () => curMs, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const campWait = parseCampaign(
        await fs.read('indexes/recovery/account-commits__account_byetevinn.json'),
      );
      expect(campWait?.pendingWindows?.[0]?.nextEligibleAt).toBe('2026-12-08T03:30:00Z');

      // Advance past +30m -> succeeds
      curMs += 700_000;
      await recoverAccountSources(
        fs,
        { store, budget: createBudget(50), now: () => curMs, methodologyVersion: '1' },
        [col],
        sources,
        { allowOwnPersonal: true },
        1,
        5,
        '2026-12-01T03:00:00Z',
      );
      const campDone = parseCampaign(
        await fs.read('indexes/recovery/account-commits__account_byetevinn.json'),
      );
      expect(campDone?.pendingWindows ?? []).toHaveLength(0);
      await store.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
