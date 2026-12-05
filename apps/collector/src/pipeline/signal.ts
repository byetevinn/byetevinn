import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const SIGNAL_MAX_AGE_MS = 15 * 60 * 1000;
export const DISPATCH_COOLDOWN_MS = 15 * 60 * 1000;

export const OpaqueSignalSchema = z
  .object({
    version: z.literal(1),
    origin: z.literal('public-detector'),
    signalId: z.string().regex(/^[0-9a-f]{32}$/),
    issuedAt: z.string().datetime(),
    nonce: z.string().regex(/^[0-9a-f]{16}$/),
    hmac: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();

export type OpaqueSignal = z.infer<typeof OpaqueSignalSchema>;

function signPayload(s: Omit<OpaqueSignal, 'hmac'>, secret: string): string {
  const payload = `${s.version}:${s.origin}:${s.signalId}:${s.issuedAt}:${s.nonce}`;
  return createHmac('sha256', secret).update(payload).digest('hex');
}

/** Builds a minimal opaque dispatch signal with no private identifiers, repos, or event payloads. */
export function createOpaqueSignal(
  opts: { now?: () => number; secret?: string } = {},
): OpaqueSignal {
  const nowMs = (opts.now ?? Date.now)();
  const base: Omit<OpaqueSignal, 'hmac'> = {
    version: 1,
    origin: 'public-detector',
    signalId: randomBytes(16).toString('hex'),
    issuedAt: new Date(nowMs).toISOString(),
    nonce: randomBytes(8).toString('hex'),
  };
  if (opts.secret && opts.secret.length >= 16) {
    return { ...base, hmac: signPayload(base, opts.secret) };
  }
  return base;
}

export type SignalVerifyResult =
  | { ok: true; signal: OpaqueSignal }
  | {
      ok: false;
      reason: 'invalid' | 'expired' | 'future' | 'replay' | 'bad-hmac' | 'missing-hmac';
    };

/** Verifies origin, freshness, anti-replay deduplication, and optional HMAC on an opaque signal. */
export function verifyOpaqueSignal(
  raw: unknown,
  opts: {
    now?: () => number;
    seenIds: Set<string>;
    secret?: string;
    maxAgeMs?: number;
  },
): SignalVerifyResult {
  const parsed = OpaqueSignalSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const s = parsed.data;
  const nowMs = (opts.now ?? Date.now)();
  const issuedMs = Date.parse(s.issuedAt);
  const maxAge = opts.maxAgeMs ?? SIGNAL_MAX_AGE_MS;
  if (issuedMs > nowMs + 60_000) return { ok: false, reason: 'future' };
  if (nowMs - issuedMs > maxAge) return { ok: false, reason: 'expired' };
  if (opts.seenIds.has(s.signalId)) return { ok: false, reason: 'replay' };

  if (opts.secret) {
    if (!s.hmac) return { ok: false, reason: 'missing-hmac' };
    const expected = signPayload(
      {
        version: s.version,
        origin: s.origin,
        signalId: s.signalId,
        issuedAt: s.issuedAt,
        nonce: s.nonce,
      },
      opts.secret,
    );
    const a = Buffer.from(s.hmac, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad-hmac' };
  }

  opts.seenIds.add(s.signalId);
  return { ok: true, signal: s };
}

export interface PublicProbeDecision {
  dispatch: boolean;
  reason: 'not-modified' | 'cooldown' | 'probe-failed' | 'changed';
}

/** Decides whether a public ETag probe should trigger a conditional private sync. */
export function evaluatePublicProbe(input: {
  httpStatus: number;
  previousEtag: string | null;
  nextEtag: string | null;
  lastDispatchAtMs: number | null;
  nowMs: number;
  cooldownMs?: number;
}): PublicProbeDecision {
  if (input.httpStatus === 304) return { dispatch: false, reason: 'not-modified' };
  if (input.httpStatus < 200 || input.httpStatus >= 300) {
    return { dispatch: false, reason: 'probe-failed' };
  }
  if (
    input.previousEtag !== null &&
    input.nextEtag !== null &&
    input.previousEtag === input.nextEtag
  ) {
    return { dispatch: false, reason: 'not-modified' };
  }
  const cooldown = input.cooldownMs ?? DISPATCH_COOLDOWN_MS;
  if (input.lastDispatchAtMs !== null && input.nowMs - input.lastDispatchAtMs < cooldown) {
    return { dispatch: false, reason: 'cooldown' };
  }
  return { dispatch: true, reason: 'changed' };
}
