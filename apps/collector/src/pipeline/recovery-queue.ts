import type { Checkpoint } from '@byetevinn/storage';
import { splitIsoRange } from '../collectors/github/account-search.js';
import type { Gap } from '../collectors/types.js';

export interface PendingRecoveryWindow {
  from: string;
  to: string;
  cursor: string | null;
  attempts: number;
  reason: string;
}

export interface RecoveryCampaign {
  version: 2;
  anchorIso: string;
  bandIndex: number;
  cursor: string | null;
  policyHash: string;
  completedFrom: string | null;
  completedTo: string | null;
  openGaps: Gap[];
  pendingWindows?: PendingRecoveryWindow[];
  exhausted: boolean;
}

const TRANSIENT_REASONS = new Set(['rate-limited', 'secondary-rate-limit', 'network', 'timeout']);
const SPLITTABLE_REASONS = new Set(['no-progress', 'search-cap', 'search-limit']);

export function parseCampaign(raw: string | null): RecoveryCampaign | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<RecoveryCampaign>;
    return p.version === 2 && typeof p.anchorIso === 'string' ? (p as RecoveryCampaign) : null;
  } catch {
    return null;
  }
}

export const campaignAuxFile = (key: string, camp: RecoveryCampaign) => ({
  path: `indexes/recovery/${key}.json`,
  data: JSON.stringify(camp),
});

/**
 * Enqueues a gap into `camp.pendingWindows` using adaptive bisection for Search/no-progress caps
 * or bounded retry for transient errors. Returns `true` if queued for retry, `false` if permanent.
 */
export function enqueueGapForRetry(
  camp: RecoveryCampaign,
  gap: Gap,
  attempts = 0,
  maxAttempts = 3,
): boolean {
  const queue = (camp.pendingWindows ??= []);
  if (SPLITTABLE_REASONS.has(gap.reason)) {
    const split = splitIsoRange(gap.from, gap.to);
    if (split) {
      queue.unshift(
        { from: gap.from, to: split[0], cursor: null, attempts: 0, reason: gap.reason },
        { from: split[1], to: gap.to, cursor: null, attempts: 0, reason: gap.reason },
      );
      return true;
    }
    camp.openGaps.push({ from: gap.from, to: gap.to, reason: `${gap.reason}-unsplittable` });
    return false;
  }
  if (TRANSIENT_REASONS.has(gap.reason) && attempts + 1 < maxAttempts) {
    queue.push({
      from: gap.from,
      to: gap.to,
      cursor: null,
      attempts: attempts + 1,
      reason: gap.reason,
    });
    return true;
  }
  camp.openGaps.push(gap);
  return false;
}

/** Moves any pre-existing `openGaps` that are splittable or transient into `pendingWindows` once. */
export function promoteRetryableGaps(camp: RecoveryCampaign): void {
  if (camp.openGaps.length === 0) return;
  const current = camp.openGaps.splice(0, camp.openGaps.length);
  for (const g of current) enqueueGapForRetry(camp, g, 0);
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
    ...camp.openGaps,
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
