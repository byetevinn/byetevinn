import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStateFs } from '@byetevinn/storage';
import {
  consumeOpaqueSignal,
  createOpaqueSignal,
  evaluatePublicProbe,
  verifyOpaqueSignal,
} from '../signal.js';

describe('opaque detector signal', () => {
  it('requires HMAC in production mode and persists durable anti-replay in SQLite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-signal-sqlite-'));
    try {
      const t = Date.parse('2026-12-05T12:00:00Z');
      const now = () => t;
      const secret = 'test-signal-secret-0123456789abcdef';
      const unsigned = createOpaqueSignal({ now });
      const signed = createOpaqueSignal({ now, secret });

      const fs1 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      // Missing secret fails closed
      expect(await consumeOpaqueSignal(fs1, signed, { now, requireHmac: true })).toEqual({
        ok: false,
        reason: 'missing-secret',
      });
      // Unsigned signal fails closed
      expect(await consumeOpaqueSignal(fs1, unsigned, { now, secret, requireHmac: true })).toEqual({
        ok: false,
        reason: 'missing-hmac',
      });
      // Valid signed signal succeeds and is persisted
      expect(await consumeOpaqueSignal(fs1, signed, { now, secret, requireHmac: true })).toEqual({
        ok: true,
        signal: signed,
      });
      await fs1.close?.();

      // Re-opening SQLite on a separate runner still rejects replay
      const fs2 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      expect(await consumeOpaqueSignal(fs2, signed, { now, secret, requireHmac: true })).toEqual({
        ok: false,
        reason: 'replay',
      });
      await fs2.close?.();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects tampered, future, and expired signals', () => {
    let t = Date.parse('2026-12-05T12:00:00Z');
    const now = () => t;
    const secret = 'test-signal-secret-0123456789abcdef';
    const signal = createOpaqueSignal({ now, secret });

    const tampered = { ...signal, signalId: 'a'.repeat(32) };
    expect(verifyOpaqueSignal(tampered, { now, seenIds: new Set(), secret })).toEqual({
      ok: false,
      reason: 'bad-hmac',
    });

    t -= 5 * 60 * 1000;
    expect(verifyOpaqueSignal(signal, { now, seenIds: new Set(), secret })).toEqual({
      ok: false,
      reason: 'future',
    });

    t += 25 * 60 * 1000;
    expect(verifyOpaqueSignal(signal, { now, seenIds: new Set(), secret })).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('evaluates public ETag probes fail-closed with durable pending state and cooldown', () => {
    const nowMs = Date.parse('2026-12-05T12:00:00Z');
    expect(
      evaluatePublicProbe({
        httpStatus: 304,
        previousEtag: '"abc"',
        lastDispatchedEtag: '"abc"',
        pendingDispatch: false,
        nextEtag: '"abc"',
        lastDispatchAtMs: null,
        nowMs,
      }),
    ).toEqual({ dispatch: false, pendingDispatch: false, reason: 'not-modified' });

    // 304 after cooldown when a previous change was held back still dispatches
    expect(
      evaluatePublicProbe({
        httpStatus: 304,
        previousEtag: '"def"',
        lastDispatchedEtag: '"abc"',
        pendingDispatch: true,
        nextEtag: '"def"',
        lastDispatchAtMs: nowMs - 20 * 60 * 1000,
        nowMs,
      }),
    ).toEqual({ dispatch: true, pendingDispatch: true, reason: 'pending-retry' });

    expect(
      evaluatePublicProbe({
        httpStatus: 503,
        previousEtag: '"abc"',
        pendingDispatch: true,
        nextEtag: null,
        lastDispatchAtMs: null,
        nowMs,
      }),
    ).toEqual({ dispatch: false, pendingDispatch: true, reason: 'probe-failed' });

    // Daily cap preserves pendingDispatch=true so signals coalesce without loss
    expect(
      evaluatePublicProbe({
        httpStatus: 200,
        previousEtag: '"abc"',
        lastDispatchedEtag: '"abc"',
        pendingDispatch: false,
        nextEtag: '"xyz"',
        lastDispatchAtMs: nowMs - 20 * 60 * 1000,
        nowMs,
        dispatchesToday: 12,
        maxDispatchesPerDay: 12,
      }),
    ).toEqual({ dispatch: false, pendingDispatch: true, reason: 'daily-cap' });
  });
});
