import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { StateFs } from '@byetevinn/storage';
import { withStateLock } from '@byetevinn/storage';
import { z } from 'zod';

export const SIGNAL_MAX_AGE_MS = 15 * 60 * 1000;
export const DISPATCH_COOLDOWN_MS = 15 * 60 * 1000;
export const MAX_DISPATCHES_PER_DAY = 12;
export const SEEN_SIGNALS_PATH = 'signals/seen.json';

export const OpaqueSignalSchema = z
  .object({
    version: z.literal(1),
    origin: z.enum(['public-detector', 'private-detector']),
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
  opts: {
    now?: () => number;
    secret?: string;
    origin?: 'public-detector' | 'private-detector';
  } = {},
): OpaqueSignal {
  const nowMs = (opts.now ?? Date.now)();
  const base: Omit<OpaqueSignal, 'hmac'> = {
    version: 1,
    origin: opts.origin ?? 'public-detector',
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
      reason:
        | 'invalid'
        | 'expired'
        | 'future'
        | 'replay'
        | 'bad-hmac'
        | 'missing-hmac'
        | 'missing-secret';
    };

/** Verifies origin, freshness, anti-replay deduplication, and optional/required HMAC on an opaque signal. */
export function verifyOpaqueSignal(
  raw: unknown,
  opts: {
    now?: () => number;
    seenIds: Set<string>;
    secret?: string;
    requireHmac?: boolean;
    maxAgeMs?: number;
  },
): SignalVerifyResult {
  if (opts.requireHmac && (!opts.secret || opts.secret.length < 16)) {
    return { ok: false, reason: 'missing-secret' };
  }
  const parsed = OpaqueSignalSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, reason: 'invalid' };
  const s = parsed.data;
  const nowMs = (opts.now ?? Date.now)();
  const issuedMs = Date.parse(s.issuedAt);
  const maxAge = opts.maxAgeMs ?? SIGNAL_MAX_AGE_MS;
  if (issuedMs > nowMs + 60_000) return { ok: false, reason: 'future' };
  if (nowMs - issuedMs > maxAge) return { ok: false, reason: 'expired' };
  if (opts.seenIds.has(s.signalId)) return { ok: false, reason: 'replay' };

  if (opts.secret || opts.requireHmac) {
    if (!s.hmac) return { ok: false, reason: 'missing-hmac' };
    const expected = signPayload(
      {
        version: s.version,
        origin: s.origin,
        signalId: s.signalId,
        issuedAt: s.issuedAt,
        nonce: s.nonce,
      },
      opts.secret!,
    );
    const a = Buffer.from(s.hmac, 'hex');
    const b = Buffer.from(expected, 'hex');
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad-hmac' };
  }

  opts.seenIds.add(s.signalId);
  return { ok: true, signal: s };
}

/** Verifies an opaque signal and durably persists its ID under the F49 state lock for anti-replay. */
export async function consumeOpaqueSignal(
  fs: StateFs,
  raw: unknown,
  opts: {
    now?: () => number;
    secret?: string;
    requireHmac?: boolean;
    maxAgeMs?: number;
    owner?: string;
  } = {},
): Promise<SignalVerifyResult> {
  const now = opts.now ?? Date.now;
  const nowMs = now();
  const maxAge = opts.maxAgeMs ?? SIGNAL_MAX_AGE_MS;

  return withStateLock(fs, opts.owner ?? 'signal-verify', now, async (fenced) => {
    const rawSeen = await fenced.read(SEEN_SIGNALS_PATH);
    let entries: Array<{ id: string; expiresAt: number }> = [];
    if (rawSeen !== null) {
      try {
        const parsed = JSON.parse(rawSeen) as Array<{ id: string; expiresAt: number }>;
        if (Array.isArray(parsed)) entries = parsed.filter((e) => e.expiresAt > nowMs);
      } catch {
        entries = [];
      }
    }
    const seenIds = new Set(entries.map((e) => e.id));
    const res = verifyOpaqueSignal(raw, {
      now,
      seenIds,
      ...(opts.secret !== undefined && { secret: opts.secret }),
      ...(opts.requireHmac !== undefined && { requireHmac: opts.requireHmac }),
      maxAgeMs: maxAge,
    });
    if (!res.ok) return res;
    entries.push({ id: res.signal.signalId, expiresAt: nowMs + maxAge });
    await fenced.writeAtomic(SEEN_SIGNALS_PATH, JSON.stringify(entries));
    return res;
  });
}

export interface PublicProbeDecision {
  dispatch: boolean;
  pendingDispatch: boolean;
  reason:
    | 'not-modified'
    | 'cooldown'
    | 'daily-cap'
    | 'probe-failed'
    | 'changed'
    | 'pending-retry'
    | 'self-publication';
}

/** Decides whether a public ETag probe should trigger a conditional private sync without dropping pending changes. */
export function evaluatePublicProbe(input: {
  httpStatus: number;
  previousEtag: string | null;
  lastDispatchedEtag?: string | null;
  pendingDispatch?: boolean;
  nextEtag: string | null;
  lastDispatchAtMs: number | null;
  nowMs: number;
  cooldownMs?: number;
  dispatchesToday?: number;
  maxDispatchesPerDay?: number;
  selfPublicationOnly?: boolean;
}): PublicProbeDecision {
  const prevPending = input.pendingDispatch === true;
  if (input.httpStatus < 200 || (input.httpStatus >= 300 && input.httpStatus !== 304)) {
    return { dispatch: false, pendingDispatch: prevPending, reason: 'probe-failed' };
  }
  if (input.selfPublicationOnly && !prevPending) {
    return { dispatch: false, pendingDispatch: false, reason: 'self-publication' };
  }

  let pending = prevPending;
  let reason: PublicProbeDecision['reason'] = prevPending ? 'pending-retry' : 'not-modified';
  if (input.httpStatus !== 304) {
    const baselineEtag =
      input.lastDispatchedEtag !== undefined ? input.lastDispatchedEtag : input.previousEtag;
    if (baselineEtag === null || input.nextEtag === null || baselineEtag !== input.nextEtag) {
      pending = true;
      reason = 'changed';
    }
  }
  if (!pending) {
    return { dispatch: false, pendingDispatch: false, reason: 'not-modified' };
  }
  const cooldown = input.cooldownMs ?? DISPATCH_COOLDOWN_MS;
  if (input.lastDispatchAtMs !== null && input.nowMs - input.lastDispatchAtMs < cooldown) {
    return { dispatch: false, pendingDispatch: true, reason: 'cooldown' };
  }
  const maxPerDay = input.maxDispatchesPerDay ?? MAX_DISPATCHES_PER_DAY;
  if ((input.dispatchesToday ?? 0) >= maxPerDay) {
    return { dispatch: false, pendingDispatch: true, reason: 'daily-cap' };
  }
  return { dispatch: true, pendingDispatch: true, reason };
}
