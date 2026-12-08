import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyOpaqueSignal } from '../../apps/collector/src/pipeline/signal.js';
import { confirmPrivateDispatch, runPrivateDetect } from '../ops/detect-private.js';

describe('runPrivateDetect', () => {
  it('fails closed when SOURCE_READ_TOKEN is missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-priv-detect-'));
    try {
      const res = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile: join(dir, 'probe.json'),
      });
      expect(res.dispatch).toBe(false);
      expect(res.reason).toBe('missing-token');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('uses ETag, enforces 15m cooldown, retries 503, and emits verifiable anti-replay signal', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-priv-detect-'));
    try {
      const cacheFile = join(dir, 'probe.json');
      let nowMs = Date.parse('2026-12-07T12:00:00Z');
      const now = () => nowMs;
      const secret = 'private-signal-secret-0123456789';
      const token = 'ghp_test_token_boundary';
      const sleepImpl = async () => undefined;

      // 1. Transient 503 then 200 -> retries and dispatches
      let attempts = 0;
      const first = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async (_url, init) => {
          attempts++;
          const hdrs = init?.headers as Record<string, string>;
          expect(hdrs['Authorization']).toBe(`Bearer ${token}`);
          if (attempts === 1) return new Response(null, { status: 503 });
          return new Response('[{"type":"PushEvent","payload":{"ref":"refs/heads/main"}}]', {
            status: 200,
            headers: { etag: '"priv-1"' },
          });
        },
      });
      expect(attempts).toBe(2);
      expect(first.dispatch).toBe(true);
      expect(first.signal?.origin).toBe('private-detector');

      // Anti-replay verification accepts first use and rejects replay
      const seenIds = new Set<string>();
      const v1 = verifyOpaqueSignal(first.signal, {
        now,
        seenIds,
        secret,
        requireHmac: true,
      });
      expect(v1.ok).toBe(true);
      seenIds.add(first.signal!.signalId);
      const v2 = verifyOpaqueSignal(first.signal, {
        now,
        seenIds,
        secret,
        requireHmac: true,
      });
      expect(v2).toEqual({ ok: false, reason: 'replay' });

      confirmPrivateDispatch(cacheFile, nowMs);

      // 2. 304 Not Modified -> no-op
      nowMs += 5 * 60 * 1000;
      const notMod = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async (_url, init) => {
          const hdrs = init?.headers as Record<string, string>;
          expect(hdrs['If-None-Match']).toBe('"priv-1"');
          return new Response(null, { status: 304, headers: { etag: '"priv-1"' } });
        },
      });
      expect(notMod.dispatch).toBe(false);
      expect(notMod.reason).toBe('not-modified');

      // 3. New activity within 15m cooldown -> held with pendingDispatch=true
      nowMs += 2 * 60 * 1000;
      const cooled = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async () =>
          new Response('[{"type":"PullRequestEvent"}]', {
            status: 200,
            headers: { etag: '"priv-2"' },
          }),
      });
      expect(cooled.dispatch).toBe(false);
      expect(cooled.pendingDispatch).toBe(true);
      expect(cooled.reason).toBe('cooldown');

      // 4. Persistent 503 -> safe fallback preserving pendingDispatch and ETag
      const failed = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async () => new Response(null, { status: 503 }),
      });
      expect(failed.dispatch).toBe(false);
      expect(failed.pendingDispatch).toBe(true);
      expect(failed.reason).toBe('probe-error');

      // 5. After 15m cooldown, 304 flushes pendingDispatch
      nowMs += 15 * 60 * 1000;
      const flushed = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async () => new Response(null, { status: 304, headers: { etag: '"priv-2"' } }),
      });
      expect(flushed.dispatch).toBe(true);
      expect(flushed.reason).toBe('pending-retry');
      confirmPrivateDispatch(cacheFile, nowMs);

      // 6. Enforces 12/day cap
      for (let i = 0; i < 10; i++) {
        nowMs += 16 * 60 * 1000;
        const r = await runPrivateDetect({
          login: 'byetevinn',
          cacheFile,
          token,
          now,
          signalSecret: secret,
          sleepImpl,
          fetchImpl: async () =>
            new Response('[{"type":"PushEvent"}]', {
              status: 200,
              headers: { etag: `"priv-${i + 3}"` },
            }),
        });
        expect(r.dispatch).toBe(true);
        confirmPrivateDispatch(cacheFile, nowMs);
      }
      nowMs += 16 * 60 * 1000;
      const capped = await runPrivateDetect({
        login: 'byetevinn',
        cacheFile,
        token,
        now,
        signalSecret: secret,
        sleepImpl,
        fetchImpl: async () =>
          new Response('[{"type":"PushEvent"}]', {
            status: 200,
            headers: { etag: '"priv-over"' },
          }),
      });
      expect(capped.dispatch).toBe(false);
      expect(capped.reason).toBe('daily-cap');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
