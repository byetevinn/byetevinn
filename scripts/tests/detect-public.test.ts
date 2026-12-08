import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { confirmPublicDispatch, runPublicDetect } from '../ops/detect-public.js';

describe('runPublicDetect', () => {
  it('persists pending changes across cooldown/304/failed POST and ignores self-publication on generated', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-detect-'));
    try {
      const cacheFile = join(dir, 'probe.json');
      let nowMs = Date.parse('2026-12-05T12:00:00Z');
      const now = () => nowMs;
      const secret = 'test-signal-secret-0123456789abcdef';

      // 1. Initial change: dispatches, and delivery is confirmed
      const first = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () =>
          new Response('[{"type":"PushEvent","payload":{"ref":"refs/heads/main"}}]', {
            status: 200,
            headers: { etag: '"etag-1"' },
          }),
      });
      expect(first.dispatch).toBe(true);
      expect(first.reason).toBe('changed');
      confirmPublicDispatch(cacheFile, nowMs);

      // 2. 304 Not Modified -> no-op
      nowMs += 5 * 60 * 1000;
      const second = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async (_url, init) => {
          const hdrs = init?.headers as Record<string, string>;
          expect(hdrs['If-None-Match']).toBe('"etag-1"');
          return new Response(null, { status: 304, headers: { etag: '"etag-1"' } });
        },
      });
      expect(second.dispatch).toBe(false);
      expect(second.pendingDispatch).toBe(false);
      expect(second.reason).toBe('not-modified');

      // 3. New activity during cooldown -> held back, pendingDispatch=true persisted
      nowMs += 2 * 60 * 1000;
      const throttled = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () =>
          new Response('[{"type":"PullRequestEvent"}]', {
            status: 200,
            headers: { etag: '"etag-2"' },
          }),
      });
      expect(throttled.dispatch).toBe(false);
      expect(throttled.pendingDispatch).toBe(true);
      expect(throttled.reason).toBe('cooldown');

      // 4. After cooldown, GitHub returns 304 for etag-2 -> pending change is NOT lost
      nowMs += 15 * 60 * 1000;
      const retry = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"etag-2"' } }),
      });
      expect(retry.dispatch).toBe(true);
      expect(retry.reason).toBe('pending-retry');
      // Simulate failed POST: confirmPublicDispatch NOT called -> next run still retries
      nowMs += 5 * 60 * 1000;
      const afterFailedPost = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"etag-2"' } }),
      });
      expect(afterFailedPost.dispatch).toBe(true);
      confirmPublicDispatch(cacheFile, nowMs);

      // 5. Self-publication push to refs/heads/generated does not trigger a loop
      nowMs += 20 * 60 * 1000;
      const selfPub = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () =>
          new Response('[{"type":"PushEvent","payload":{"ref":"refs/heads/generated"}}]', {
            status: 200,
            headers: { etag: '"etag-3"' },
          }),
      });
      expect(selfPub.dispatch).toBe(false);
      expect(selfPub.reason).toBe('self-publication');

      // 6. Daily cap (2 dispatches already confirmed today) holds back change with pendingDispatch=true, then releases on next UTC day
      nowMs += 20 * 60 * 1000;
      const capped = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        maxDispatchesPerDay: 2,
        fetchImpl: async () =>
          new Response('[{"type":"PushEvent","payload":{"ref":"refs/heads/main"}}]', {
            status: 200,
            headers: { etag: '"etag-4"' },
          }),
      });
      expect(capped.dispatch).toBe(false);
      expect(capped.pendingDispatch).toBe(true);
      expect(capped.reason).toBe('daily-cap');

      // Next UTC day resets daily counter and dispatches pending change; failed POST does NOT increment daily count
      nowMs = Date.parse('2026-12-06T00:05:00Z');
      const nextDay = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        maxDispatchesPerDay: 2,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"etag-4"' } }),
      });
      expect(nextDay.dispatch).toBe(true);
      expect(nextDay.reason).toBe('pending-retry');
      // Without confirmPublicDispatch (e.g. failed POST), dispatchesToday stays 0 so a 2nd retry is not blocked by daily cap
      nowMs += 5 * 60 * 1000;
      const retryAfterFailedPost = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        maxDispatchesPerDay: 1,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"etag-4"' } }),
      });
      expect(retryAfterFailedPost.dispatch).toBe(true);
      expect(retryAfterFailedPost.reason).toBe('pending-retry');

      // Cache miss (missing file) starts safely without crashing
      const coldMiss = await runPublicDetect({
        login: 'byetevinn',
        cacheFile: join(dir, 'missing-cache.json'),
        now,
        signalSecret: secret,
        fetchImpl: async () => new Response(null, { status: 304 }),
      });
      expect(coldMiss.dispatch).toBe(false);
      expect(coldMiss.reason).toBe('not-modified');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('emits public-heartbeat after interval without public activity and coalesces with recent events', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-hb-'));
    try {
      const cacheFile = join(dir, 'hb-probe.json');
      let nowMs = Date.parse('2026-12-08T00:00:00Z');
      const now = () => nowMs;
      const secret = 'test-signal-secret-0123456789abcdef';
      const hbMs = 3 * 60 * 60 * 1000;

      // Initial public event at 00:00
      const e1 = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        heartbeatIntervalMs: hbMs,
        fetchImpl: async () =>
          new Response('[{"type":"PushEvent","payload":{"ref":"refs/heads/main"}}]', {
            status: 200,
            headers: { etag: '"e1"' },
          }),
      });
      expect(e1.dispatch).toBe(true);
      expect(e1.signal?.origin).toBe('public-detector');
      confirmPublicDispatch(cacheFile, nowMs);

      // 1h later, 304 Not Modified -> coalesced, no heartbeat yet
      nowMs += 60 * 60 * 1000;
      const e2 = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        heartbeatIntervalMs: hbMs,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"e1"' } }),
      });
      expect(e2.dispatch).toBe(false);
      expect(e2.reason).toBe('not-modified');

      // 3h after last dispatch, 304 Not Modified -> triggers public-heartbeat
      nowMs += 2 * 60 * 60 * 1000;
      const hb = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        heartbeatIntervalMs: hbMs,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"e1"' } }),
      });
      expect(hb.dispatch).toBe(true);
      expect(hb.reason).toBe('heartbeat');
      expect(hb.signal?.origin).toBe('public-heartbeat');
      expect(hb.signal?.hmac).toMatch(/^[0-9a-f]{64}$/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
