import { GithubError } from '@byetevinn/github-client';
import { StateError, type Checkpoint } from '@byetevinn/storage';
import { z } from 'zod';
import { splitIsoRange } from '../collectors/github/account-search.js';
import type { Gap } from '../collectors/types.js';

export interface RecoveryGap extends Gap {
  attempts?: number;
  exhausted?: boolean;
}

export interface PendingRecoveryWindow {
  id: string;
  from: string;
  to: string;
  cursor: string | null;
  attempts: number;
  reason: string;
  nextEligibleAt?: string;
}

export interface RecoveryCampaign {
  version: 2;
  anchorIso: string;
  bandIndex: number;
  cursor: string | null;
  policyHash: string;
  completedFrom: string | null;
  completedTo: string | null;
  openGaps: RecoveryGap[];
  pendingWindows?: PendingRecoveryWindow[];
  exhausted: boolean;
}

const TRANSIENT_REASONS = new Set([
  'rate-limited',
  'secondary-rate-limit',
  'network',
  'timeout',
  'server',
]);
const SPLITTABLE_REASONS = new Set(['no-progress', 'search-cap', 'search-limit']);
export const DEFAULT_BASE_BACKOFF_MS = 30_000;
export const DEFAULT_MAX_BACKOFF_MS = 900_000;

const GapSchema = z
  .object({
    from: z.string().min(1),
    to: z.string().min(1),
    reason: z.string().min(1),
    attempts: z.number().int().nonnegative().optional(),
    exhausted: z.boolean().optional(),
  })
  .strict();

const PendingWindowSchema = z
  .object({
    id: z.string().min(1).optional(),
    from: z.string().min(1),
    to: z.string().min(1),
    cursor: z.string().nullable(),
    attempts: z.number().int().nonnegative(),
    reason: z.string().min(1),
    nextEligibleAt: z.string().min(1).optional(),
  })
  .strict();

const CampaignSchema = z
  .object({
    version: z.literal(2),
    anchorIso: z.string().min(1),
    bandIndex: z.number().int().nonnegative(),
    cursor: z.string().nullable(),
    policyHash: z.string().min(1),
    completedFrom: z.string().nullable(),
    completedTo: z.string().nullable(),
    openGaps: z.array(GapSchema),
    pendingWindows: z.array(PendingWindowSchema).optional(),
    exhausted: z.boolean(),
  })
  .strict();

const windowId = (from: string, to: string): string => `${from}..${to}`;

/** Parses and validates persisted recovery queue; throws `STATE_CORRUPT` on invalid JSON or schema. */
export function parseCampaign(raw: string | null): RecoveryCampaign | null {
  if (raw === null) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new StateError('STATE_CORRUPT', 'recovery campaign unreadable');
  }
  const parsed = CampaignSchema.safeParse(json);
  if (!parsed.success) throw new StateError('STATE_CORRUPT', 'recovery campaign invalid');
  const data = parsed.data;
  return {
    version: data.version,
    anchorIso: data.anchorIso,
    bandIndex: data.bandIndex,
    cursor: data.cursor,
    policyHash: data.policyHash,
    completedFrom: data.completedFrom,
    completedTo: data.completedTo,
    exhausted: data.exhausted,
    openGaps: data.openGaps.map((g) => ({
      from: g.from,
      to: g.to,
      reason: g.reason,
      ...(g.attempts !== undefined && { attempts: g.attempts }),
      ...(g.exhausted !== undefined && { exhausted: g.exhausted }),
    })),
    ...(data.pendingWindows && {
      pendingWindows: data.pendingWindows.map((w) => ({
        id: w.id ?? windowId(w.from, w.to),
        from: w.from,
        to: w.to,
        cursor: w.cursor,
        attempts: w.attempts,
        reason: w.reason,
        ...(w.nextEligibleAt !== undefined && { nextEligibleAt: w.nextEligibleAt }),
      })),
    }),
  };
}

export const campaignAuxFile = (key: string, camp: RecoveryCampaign) => ({
  path: `indexes/recovery/${key}.json`,
  data: JSON.stringify(camp),
});

export function extractRetryHintMs(err: unknown, nowMs: number): number | undefined {
  if (!(err instanceof GithubError)) return undefined;
  if (err.hints.retryAfterSec !== undefined) return Math.max(0, err.hints.retryAfterSec * 1000);
  if (err.hints.resetEpochSec !== undefined) {
    return Math.max(0, err.hints.resetEpochSec * 1000 - nowMs);
  }
  return undefined;
}

export function computeBackoffMs(attempts: number, hintMs?: number): number {
  const exp = Math.min(DEFAULT_MAX_BACKOFF_MS, DEFAULT_BASE_BACKOFF_MS * 2 ** attempts);
  return Math.min(DEFAULT_MAX_BACKOFF_MS, Math.max(exp, hintMs ?? 0));
}

export interface EnqueueGapOpts {
  attempts?: number;
  maxAttempts?: number;
  cursor?: string | null;
  nowMs?: number;
  hintMs?: number;
}

/**
 * Enqueues a gap into `camp.pendingWindows` using adaptive bisection for Search/no-progress caps
 * or deterministic bounded backoff for transient errors. Exhausted gaps are marked `exhausted: true`
 * in `openGaps` and never reset on restart.
 */
export function enqueueGapForRetry(
  camp: RecoveryCampaign,
  gap: Gap,
  opts: EnqueueGapOpts = {},
): boolean {
  const attempts = opts.attempts ?? 0;
  const maxAttempts = opts.maxAttempts ?? 3;
  const queue = (camp.pendingWindows ??= []);
  if (SPLITTABLE_REASONS.has(gap.reason)) {
    const split = splitIsoRange(gap.from, gap.to);
    if (split) {
      queue.unshift(
        {
          id: windowId(gap.from, split[0]),
          from: gap.from,
          to: split[0],
          cursor: null,
          attempts: 0,
          reason: gap.reason,
        },
        {
          id: windowId(split[1], gap.to),
          from: split[1],
          to: gap.to,
          cursor: null,
          attempts: 0,
          reason: gap.reason,
        },
      );
      return true;
    }
    camp.openGaps.push({
      from: gap.from,
      to: gap.to,
      reason: `${gap.reason}-unsplittable`,
      attempts: attempts + 1,
      exhausted: true,
    });
    return false;
  }
  if (TRANSIENT_REASONS.has(gap.reason) && attempts + 1 < maxAttempts) {
    const nextMs = (opts.nowMs ?? Date.now()) + computeBackoffMs(attempts, opts.hintMs);
    const nextEligibleAt = new Date(nextMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    queue.push({
      id: windowId(gap.from, gap.to),
      from: gap.from,
      to: gap.to,
      cursor: opts.cursor ?? null,
      attempts: attempts + 1,
      reason: gap.reason,
      nextEligibleAt,
    });
    return true;
  }
  camp.openGaps.push({
    from: gap.from,
    to: gap.to,
    reason: gap.reason,
    attempts: attempts + 1,
    ...(TRANSIENT_REASONS.has(gap.reason) && { exhausted: true }),
  });
  return false;
}

/** Promotes legacy unexhausted retryable `openGaps` into `pendingWindows`, preserving exhausted state. */
export function promoteRetryableGaps(camp: RecoveryCampaign, nowMs = Date.now()): void {
  if (camp.openGaps.length === 0) return;
  const kept: RecoveryGap[] = [];
  for (const g of camp.openGaps) {
    if (g.exhausted || (!SPLITTABLE_REASONS.has(g.reason) && !TRANSIENT_REASONS.has(g.reason))) {
      kept.push(g);
      continue;
    }
    const attempts = g.attempts ?? 0;
    if (!enqueueGapForRetry(camp, g, { attempts, nowMs })) {
      // enqueueGapForRetry already pushed permanent/exhausted gap into camp.openGaps
      kept.push(camp.openGaps.pop()!);
    }
  }
  camp.openGaps = kept;
}

/** Deliberate reopening of exhausted gaps (never automatic on restart). */
export function reopenExhaustedGaps(camp: RecoveryCampaign): number {
  let reopened = 0;
  const kept: RecoveryGap[] = [];
  for (const g of camp.openGaps) {
    if (g.exhausted && TRANSIENT_REASONS.has(g.reason)) {
      reopened++;
      (camp.pendingWindows ??= []).push({
        id: windowId(g.from, g.to),
        from: g.from,
        to: g.to,
        cursor: null,
        attempts: 0,
        reason: g.reason,
      });
    } else {
      kept.push(g);
    }
  }
  camp.openGaps = kept;
  return reopened;
}

export function nextEligiblePendingIndex(
  pending: readonly PendingRecoveryWindow[],
  nowMs: number,
): number {
  return pending.findIndex((w) => !w.nextEligibleAt || Date.parse(w.nextEligibleAt) <= nowMs);
}

export function buildRecoveryCheckpoint(
  collector: string,
  sourceId: string,
  nowIso: string,
  methodologyVersion: string,
  camp: RecoveryCampaign,
  prevLastSuccess: string | null,
): Checkpoint {
  const pending = camp.pendingWindows ?? [];
  const allGaps: Gap[] = [
    ...camp.openGaps.map((g) => ({ from: g.from, to: g.to, reason: g.reason })),
    ...pending.map((w) => ({ from: w.from, to: w.to, reason: w.reason })),
  ];
  const cleanComplete = camp.exhausted && allGaps.length === 0;
  const hasSpan = camp.completedFrom !== null && camp.completedTo !== null;
  return {
    collector,
    sourceId,
    state: cleanComplete ? 'complete' : 'running',
    lastRunAt: nowIso,
    lastSuccessAt: cleanComplete ? nowIso : prevLastSuccess,
    cursor: camp.cursor,
    window: hasSpan ? { from: camp.completedFrom!, to: camp.completedTo! } : null,
    coveredThrough: hasSpan ? camp.completedTo! : null,
    gaps: allGaps,
    schemaVersion: 1,
    methodologyVersion,
  };
}
