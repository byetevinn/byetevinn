import { ymOf } from '@byetevinn/storage';
import { carryOver, errorCode, knownOf, type Outcome, type RunCtx } from './runner.js';
import type { CollectResult, Collector, Gap } from '../collectors/types.js';

export interface ReconcileTotals {
  late: number;
  changed: number;
  removed: number;
  unchanged: number;
  /** Stored events missing upstream that were NOT removed because the enumeration was not complete. */
  skippedRemoval: number;
}

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Re-reads a recent window from scratch and reconciles the store with it: late events are added,
 * changed ones updated, and events that disappeared upstream are removed (tombstoned). Removal
 * requires a complete enumeration (no failure, budget stop or gap); otherwise nothing is deleted.
 * Collectors return everything updated since `window.from`, a superset of the events that
 * occurred in it.
 */
export async function reconcileSource(
  ctx: RunCtx,
  c: Collector,
  sourceId: string,
  days: number,
): Promise<{ outcome: Outcome; totals: ReconcileTotals }> {
  const now = ctx.now();
  const window = { from: iso(now - days * 86_400_000), to: iso(now) };
  const seen = new Map<string, CollectResult['events'][number]>();
  const observed = new Set<string>();
  const gaps: Gap[] = [];
  let cursor: string | null = null;
  let status: Outcome['status'] = 'complete';
  let code: string | undefined;
  let pages = 0;
  for (;;) {
    if (ctx.budget.remaining() <= 0) {
      status = 'partial';
      code = 'budget-exhausted';
      break;
    }
    let res: CollectResult;
    try {
      res = await c.collect({
        sourceId,
        window,
        cursor,
        budget: ctx.budget,
        signal: ctx.signal,
        known: knownOf(ctx.store),
      });
    } catch (e) {
      code = errorCode(e);
      status = code === 'budget-exhausted' ? 'partial' : 'failed';
      break;
    }
    pages++;
    for (const e of res.events) {
      seen.set(e.id, e);
      observed.add(e.id);
    }
    for (const id of res.observedIds ?? []) observed.add(id);
    gaps.push(...res.gaps);
    if (res.cursor === null) break;
    if (res.cursor === cursor) {
      status = 'failed';
      code = 'no-progress';
      break;
    }
    cursor = res.cursor;
  }
  const complete0 = status === 'complete' && gaps.length === 0;
  const stored = (
    await ctx.store.loadEvents({ fromYm: ymOf(window.from), toYm: ymOf(window.to) })
  ).filter(
    (e) =>
      e['sourceId'] === sourceId &&
      c.kinds.includes(e['kind'] as never) &&
      e.occurredAt >= window.from &&
      e.occurredAt <= window.to,
  );
  const missing = stored.filter((e) => !observed.has(e.id));
  // An enumeration that returns nothing while many events are stored is more likely broken than true.
  const suspicious = complete0 && stored.length >= 5 && observed.size === 0;
  if (suspicious) gaps.push({ from: window.from, to: window.to, reason: 'suspicious-empty' });
  const complete = complete0 && !suspicious;
  if (suspicious) {
    status = 'partial';
    code = 'suspicious-empty';
  }
  const authoritative = c.authoritativeDelete !== false;
  const remove =
    complete && authoritative ? missing.map((e) => ({ id: e.id, occurredAt: e.occurredAt })) : [];
  const nowIso = iso(now);
  const prev = await ctx.store.loadCheckpoint(`${c.name}:reconcile`, sourceId);
  const r = await ctx.store.commit({
    events: await carryOver(ctx.store, [...seen.values()]),
    remove,
    checkpoints: [
      {
        collector: `${c.name}:reconcile`,
        sourceId,
        state: complete ? 'complete' : status === 'failed' ? 'failed' : 'running',
        lastRunAt: nowIso,
        lastSuccessAt: complete ? nowIso : (prev?.lastSuccessAt ?? null),
        cursor: null,
        window,
        coveredThrough: complete ? window.to : (prev?.coveredThrough ?? null),
        gaps: complete ? [] : gaps,
        schemaVersion: 1,
        methodologyVersion: ctx.methodologyVersion,
      },
    ],
  });
  const totals: ReconcileTotals = {
    late: r.added,
    changed: r.updated,
    removed: r.removed,
    unchanged: r.unchanged,
    skippedRemoval: complete && authoritative ? 0 : missing.length,
  };
  return { outcome: { status, delta: r.delta, gaps, ...(code && { code }), pages }, totals };
}
