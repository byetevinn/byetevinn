import type { Checkpoint, Store } from '@byetevinn/storage';
import type { CollectRequest, Gap } from '../collectors/types.js';

/**
 * A re-collected event without line statistics (budget stop, truncated diff) must never erase
 * statistics already stored for the same event: richer data survives a poorer re-observation.
 */
export async function carryOver<
  E extends { id: string; occurredAt: string; updatedAt: string; code?: unknown },
>(store: Store, events: readonly E[]): Promise<E[]> {
  const missing = events.filter((e) => e.code === undefined && e.id.startsWith('commit.authored:'));
  if (missing.length === 0) return [...events];
  const stored = await store.lookup(missing);
  return events.map((e) => {
    const old = stored.get(e.id);
    return e.code === undefined && old?.['code'] !== undefined && old.updatedAt >= e.updatedAt
      ? { ...e, code: old['code'] }
      : e;
  });
}

/** Lets collectors look up what is already stored (cache hits) without exposing the store. */
export function knownOf(store: Store): NonNullable<CollectRequest['known']> {
  return async (refs) => {
    const found = await store.lookup(refs);
    return new Map([...found].map(([id, e]) => [id, e as never]));
  };
}

export function errorCode(e: unknown): string {
  const raw = (e as { kind?: unknown; code?: unknown } | null) ?? {};
  const code = (
    typeof raw.kind === 'string' ? raw.kind : typeof raw.code === 'string' ? raw.code : ''
  )
    .toLowerCase()
    .replace(/_/g, '-');
  return /^[a-z-]{1,32}$/.test(code) ? code : 'error';
}

const gapKey = (g: Gap): string => `${g.from}|${g.to}|${g.reason}`;

/** Union without duplicates: gaps are only ever added during a run, never replaced by a later page. */
export function mergeGaps(a: readonly Gap[], b: readonly Gap[]): Gap[] {
  const seen = new Map(a.map((g) => [gapKey(g), g]));
  for (const g of b) seen.set(gapKey(g), g);
  return [...seen.values()];
}

/**
 * A gap is resolved only by evidence: a fresh enumeration of a window that fully contains it. A gap
 * that merely overlaps the new window, or lies outside it, stays unresolved.
 */
export function unresolvedAfter(gaps: readonly Gap[], window: { from: string; to: string }): Gap[] {
  return gaps.filter((g) => !(g.from >= window.from && g.to <= window.to));
}

/**
 * Removes historical gaps already proven resolved by a complete, gap-free reconciliation that ran
 * at or after the checkpoint's last run under the same methodology version.
 */
export async function pruneResolvedByReconcile(
  store: Store,
  collectorName: string,
  sourceId: string,
  methodologyVersion: string,
  prev: Checkpoint | null,
  gaps: readonly Gap[],
): Promise<Gap[]> {
  if (gaps.length === 0 || !prev?.lastRunAt) return [...gaps];
  const proof = await store.loadCheckpoint(`${collectorName}:reconcile`, sourceId);
  if (
    !proof ||
    proof.state !== 'complete' ||
    proof.gaps.length > 0 ||
    proof.window === null ||
    proof.coveredThrough === null ||
    proof.lastRunAt === null ||
    proof.lastRunAt < prev.lastRunAt ||
    proof.methodologyVersion !== methodologyVersion
  ) {
    return [...gaps];
  }
  return unresolvedAfter(gaps, proof.window);
}

export const summarizeDelta = (delta: readonly { before: unknown; after: unknown }[]) => ({
  added: delta.filter((d) => d.before === null && d.after !== null).length,
  updated: delta.filter((d) => d.before !== null && d.after !== null).length,
  removed: delta.filter((d) => d.after === null).length,
});

export interface ReconcileTotalsLike {
  late: number;
  changed: number;
  removed: number;
  unchanged: number;
  skippedRemoval: number;
}

export const mergeReconcileTotals = <T extends ReconcileTotalsLike>(a: T | undefined, b: T): T =>
  !a
    ? b
    : {
        ...a,
        late: a.late + b.late,
        changed: a.changed + b.changed,
        removed: a.removed + b.removed,
        unchanged: a.unchanged + b.unchanged,
        skippedRemoval: a.skippedRemoval + b.skippedRemoval,
      };
