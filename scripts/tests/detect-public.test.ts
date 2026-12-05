import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runPublicDetect } from '../ops/detect-public.js';

describe('runPublicDetect', () => {
  it('returns no-op on 304 and dispatches an opaque signed signal on 200 change', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-detect-'));
    try {
      const cacheFile = join(dir, 'probe.json');
      let nowMs = Date.parse('2026-12-05T12:00:00Z');
      const now = () => nowMs;
      const secret = 'test-signal-secret-0123456789abcdef';

      const first = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () => new Response('[]', { status: 200, headers: { etag: '"etag-1"' } }),
      });
      expect(first.dispatch).toBe(true);
      expect(first.reason).toBe('changed');
      expect(first.signal?.origin).toBe('public-detector');
      expect(first.signal?.hmac).toMatch(/^[0-9a-f]{64}$/);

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
      expect(second.reason).toBe('not-modified');
      expect(second.signal).toBeUndefined();

      // Within 15-min cooldown, even a 200 ETag change is held back to protect private quota
      nowMs += 2 * 60 * 1000;
      const throttled = await runPublicDetect({
        login: 'byetevinn',
        cacheFile,
        now,
        signalSecret: secret,
        fetchImpl: async () => new Response('[]', { status: 200, headers: { etag: '"etag-2"' } }),
      });
      expect(throttled.dispatch).toBe(false);
      expect(throttled.reason).toBe('cooldown');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
