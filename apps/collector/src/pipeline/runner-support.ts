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

const toIso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

function subtractHiatus(g: Gap, w: { from: string; to: string }): Gap[] {
  if (w.to < g.from || w.from > g.to) return [g];
  const out: Gap[] = [];
  if (g.from < w.from) {
    const to = toIso(Date.parse(w.from) - 1000);
    if (g.from <= to) out.push({ from: g.from, to, reason: 'hiatus' });
  }
  if (w.to < g.to) {
    const from = toIso(Date.parse(w.to) + 1000);
    if (from <= g.to) out.push({ from, to: g.to, reason: 'hiatus' });
  }
  return out;
}

/**
 * A gap is resolved only by evidence: a fresh enumeration of a window that fully contains it. A gap
 * that merely overlaps the new window, or lies outside it, stays unresolved. Hiatus intervals
 * (uncollected ranges between disjoint backfills) shrink as each contiguous sub-window completes.
 */
export function unresolvedAfter(gaps: readonly Gap[], window: { from: string; to: string }): Gap[] {
  return gaps.flatMap((g) => {
    if (g.reason === 'hiatus') return subtractHiatus(g, window);
    return g.from >= window.from && g.to <= window.to ? [] : [g];
  });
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

/**
 * Computes the cumulative backfill window and any uncollected hiatus gap when an existing
 * checkpoint precedes `range.from`. Contiguous/adjacent ranges extend `cp.window` seamlessly;
 * disjoint ranges record the skipped interval as a `hiatus` gap so coverage stays `partial`.
 */
export async function planBackfillWindow(
  store: Store,
  collectorName: string,
  sourceId: string,
  methodologyVersion: string,
  cp: Checkpoint | null,
  range: { from: string; to: string },
): Promise<{
  reusable: boolean;
  covered: string | null;
  window: { from: string; to: string };
  initialGaps: Gap[];
}> {
  const reusable = Boolean(
    cp?.window && cp.methodologyVersion === methodologyVersion && cp.window.from <= range.from,
  );
  if (!reusable || !cp?.window) {
    return { reusable: false, covered: null, window: { ...range }, initialGaps: [] };
  }
  const covered = cp.coveredThrough ?? null;
  const window = {
    from: cp.window.from,
    to: cp.window.to > range.to ? cp.window.to : range.to,
  };
  const hiatus: Gap[] = [];
  if (covered !== null && Date.parse(range.from) > Date.parse(covered) + 1000) {
    const gapFrom = toIso(Date.parse(covered) + 1000);
    const gapTo = toIso(Date.parse(range.from) - 1000);
    if (gapFrom <= gapTo) hiatus.push({ from: gapFrom, to: gapTo, reason: 'hiatus' });
  }
  const pruned = await pruneResolvedByReconcile(
    store,
    collectorName,
    sourceId,
    methodologyVersion,
    cp,
    cp.gaps,
  );
  return { reusable: true, covered, window, initialGaps: mergeGaps(pruned, hiatus) };
}

/** Serializes `store.commit` calls across concurrent source workers so manifest/partition writes never race. */
export function serializeStoreCommits(store: Store): Store {
  let tail: Promise<unknown> = Promise.resolve();
  return {
    ...store,
    commit(changes) {
      const next = tail.then(
        () => store.commit(changes),
        () => store.commit(changes),
      );
      tail = next.catch(() => undefined);
      return next;
    },
  };
}

/** Aggregates per-collector status counts and sanitized failure/limit codes. */
export function summarizeOutcomes(
  outcomes: ReadonlyArray<{
    collector: string;
    out: { status: 'complete' | 'partial' | 'failed'; code?: string };
  }>,
  extraCodes: readonly string[],
): {
  byCollector: Record<string, { complete: number; partial: number; failed: number }>;
  codes: string[];
} {
  const byCollector: Record<string, { complete: number; partial: number; failed: number }> = {};
  for (const { collector, out } of outcomes) {
    const b = (byCollector[collector] ??= { complete: 0, partial: 0, failed: 0 });
    b[out.status]++;
  }
  const codes = [
    ...new Set([...outcomes.flatMap((o) => (o.out.code ? [o.out.code] : [])), ...extraCodes]),
  ];
  return { byCollector, codes };
}

/** Runs `fn` over `items` with at most `concurrency` in-flight workers, preserving input order. */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.min(items.length || 1, Math.floor(concurrency)));
  const out = new Array<R>(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      out[idx] = await fn(items[idx]!, idx);
    }
  }
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return out;
}

/** Computes the incremental sync window, expanding from an earlier initial window when requested. */
export function computeSyncWindow(
  prev: Checkpoint | null,
  resume: { windowFrom: string } | null,
  nowMs: number,
  opts: { initialDays: number; overlapMs: number; expandWindowFrom?: boolean },
): { from: string; to: string } {
  const dayMs = 86_400_000;
  const iso = (ms: number): string => new Date(ms).toISOString();
  if (resume && prev?.window) return { from: resume.windowFrom, to: prev.window.to };
  const expandFrom =
    opts.expandWindowFrom === true &&
    prev?.window?.from !== undefined &&
    prev.window.from > iso(nowMs - (opts.initialDays - 1) * dayMs)
      ? iso(nowMs - opts.initialDays * dayMs)
      : null;
  const from =
    expandFrom ??
    iso(
      prev?.coveredThrough
        ? Date.parse(prev.coveredThrough) - opts.overlapMs
        : nowMs - opts.initialDays * dayMs,
    );
  return { from, to: iso(nowMs) };
}
