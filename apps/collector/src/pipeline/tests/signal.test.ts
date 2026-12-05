import { describe, expect, it } from 'vitest';
import { createOpaqueSignal, evaluatePublicProbe, verifyOpaqueSignal } from '../signal.js';

describe('opaque detector signal', () => {
  it('creates and verifies a signed opaque signal with anti-replay', () => {
    let t = Date.parse('2026-12-05T12:00:00Z');
    const now = () => t;
    const secret = 'test-signal-secret-0123456789abcdef';
    const signal = createOpaqueSignal({ now, secret });

    expect(signal.origin).toBe('public-detector');
    expect(signal.hmac).toBeDefined();

    const seen = new Set<string>();
    const ok = verifyOpaqueSignal(signal, { now, seenIds: seen, secret });
    expect(ok).toEqual({ ok: true, signal });

    // Replay with the same signalId is rejected
    const replay = verifyOpaqueSignal(signal, { now, seenIds: seen, secret });
    expect(replay).toEqual({ ok: false, reason: 'replay' });

    // Tampered HMAC is rejected
    const tampered = { ...signal, signalId: 'a'.repeat(32) };
    expect(verifyOpaqueSignal(tampered, { now, seenIds: new Set(), secret })).toEqual({
      ok: false,
      reason: 'bad-hmac',
    });

    // Expired signal is rejected
    t += 20 * 60 * 1000;
    expect(verifyOpaqueSignal(signal, { now, seenIds: new Set(), secret })).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('evaluates public ETag probes fail-closed with cooldown', () => {
    const nowMs = Date.parse('2026-12-05T12:00:00Z');
    expect(
      evaluatePublicProbe({
        httpStatus: 304,
        previousEtag: '"abc"',
        nextEtag: '"abc"',
        lastDispatchAtMs: null,
        nowMs,
      }),
    ).toEqual({ dispatch: false, reason: 'not-modified' });

    expect(
      evaluatePublicProbe({
        httpStatus: 503,
        previousEtag: '"abc"',
        nextEtag: null,
        lastDispatchAtMs: null,
        nowMs,
      }),
    ).toEqual({ dispatch: false, reason: 'probe-failed' });

    expect(
      evaluatePublicProbe({
        httpStatus: 200,
        previousEtag: '"abc"',
        nextEtag: '"def"',
        lastDispatchAtMs: nowMs - 5 * 60 * 1000,
        nowMs,
      }),
    ).toEqual({ dispatch: false, reason: 'cooldown' });

    expect(
      evaluatePublicProbe({
        httpStatus: 200,
        previousEtag: '"abc"',
        nextEtag: '"def"',
        lastDispatchAtMs: nowMs - 20 * 60 * 1000,
        nowMs,
      }),
    ).toEqual({ dispatch: true, reason: 'changed' });
  });
});
