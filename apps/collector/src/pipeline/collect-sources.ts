import type { Checkpoint, Delta, StateFs, Store } from '@byetevinn/storage';
import type { Collector, Gap, PipelineSource } from '../collectors/types.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import { recoverAccountSources } from './account-recovery.js';
import { reconcileSource, type ReconcileTotals } from './reconcile.js';
import { backfillSource, syncSource, type Outcome, type RunCtx } from './runner.js';
import { mapPool, mergeReconcileTotals } from './runner-support.js';

export interface CollectBatchOptions {
  mode: 'sync' | 'backfill' | 'reconcile';
  collectors: readonly Collector[];
  eligible: readonly PipelineSource[];
  concurrency: number;
  range?: { from: string; to: string } | undefined;
  reconcileDays?: number | undefined;
  initialDays?: number | undefined;
  overlapHours?: number | undefined;
  dailyReconcile?: { days?: number; intervalMs?: number } | undefined;
  fs?: StateFs | undefined;
  sourceClassPolicy?: SourceClassPolicy | undefined;
}

export interface CollectBatchResult {
  outcomes: Array<{ collector: string; out: Outcome }>;
  deltas: Delta[];
  gaps: Gap[];
  reconcile?: ReconcileTotals;
}

/**
 * Runs collectors across eligible sources with bounded source-level concurrency while
 * flattening outcomes, deltas, and gaps in deterministic `(collector, source)` order.
 */
export async function collectSources(
  ctx: RunCtx,
  opts: CollectBatchOptions,
): Promise<CollectBatchResult> {
  const perSource = await mapPool(opts.eligible, opts.concurrency, async (s) => {
    const entries: Array<{ cIdx: number; collector: string; out: Outcome; rec?: ReconcileTotals }> =
      [];
    for (let cIdx = 0; cIdx < opts.collectors.length; cIdx++) {
      const c = opts.collectors[cIdx]!;
      if (!s.kinds.includes(c.kind) || (c.appliesTo && !c.appliesTo(s.id))) continue;
      let out: Outcome;
      let rec: ReconcileTotals | undefined;
      if (opts.mode === 'backfill') out = await backfillSource(ctx, c, s.id, opts.range!);
      else if (opts.mode === 'reconcile') {
        const r = await reconcileSource(ctx, c, s.id, opts.reconcileDays ?? 7);
        rec = r.totals;
        out = r.outcome;
      } else {
        const isPublicOfficial =
          s.id.startsWith('official-public:') && opts.initialDays === undefined;
        out = await syncSource(ctx, c, s.id, {
          initialDays: isPublicOfficial ? 365 : (opts.initialDays ?? 30),
          overlapMs: (opts.overlapHours ?? 48) * 3_600_000,
          ...(isPublicOfficial && { expandWindowFrom: true }),
        });
      }
      entries.push({ cIdx, collector: c.name, out, ...(rec ? { rec } : {}) });
    }
    return entries;
  });
  const deltas: Delta[] = [];
  const outcomes: Array<{ collector: string; out: Outcome }> = [];
  const gaps: Gap[] = [];
  let reconcile: ReconcileTotals | undefined;
  for (let cIdx = 0; cIdx < opts.collectors.length; cIdx++) {
    for (const sEntries of perSource) {
      const hit = sEntries.find((e) => e.cIdx === cIdx);
      if (!hit) continue;
      if (hit.rec) reconcile = mergeReconcileTotals(reconcile, hit.rec);
      outcomes.push({ collector: hit.collector, out: hit.out });
      deltas.push(...hit.out.delta);
      gaps.push(...hit.out.gaps);
    }
  }
  if (opts.mode === 'sync' && opts.dailyReconcile) {
    const intervalMs = opts.dailyReconcile.intervalMs ?? 24 * 3_600_000;
    const days = opts.dailyReconcile.days ?? 7;
    for (const s of opts.eligible) {
      for (const c of opts.collectors) {
        if (!s.kinds.includes(c.kind) || (c.appliesTo && !c.appliesTo(s.id))) continue;
        if (ctx.budget.remaining() <= 0) break;
        const syncOut = outcomes.find((o) => o.collector === c.name)?.out;
        if (syncOut && syncOut.status !== 'complete') continue;
        const recCp = await ctx.store.loadCheckpoint(`${c.name}:reconcile`, s.id);
        const lastMs = recCp?.lastSuccessAt ? Date.parse(recCp.lastSuccessAt) : Number.NaN;
        if (!Number.isFinite(lastMs) || ctx.now() - lastMs >= intervalMs) {
          const r = await reconcileSource(ctx, c, s.id, days);
          reconcile = mergeReconcileTotals(reconcile, r.totals);
          deltas.push(...r.outcome.delta);
          gaps.push(...r.outcome.gaps);
          if (r.outcome.status !== 'complete') {
            outcomes.push({ collector: `${c.name}:reconcile`, out: r.outcome });
          }
        }
      }
    }
  }
  if (opts.mode !== 'backfill' && opts.fs) {
    const rec = await recoverAccountSources(
      opts.fs,
      ctx,
      opts.collectors,
      opts.eligible,
      opts.sourceClassPolicy,
    );
    deltas.push(...rec.deltas);
    gaps.push(...rec.gaps);
  }
  return { outcomes, deltas, gaps, ...(reconcile && { reconcile }) };
}

/** Loads all sync, backfill, and reconcile checkpoints for configured collectors and sources. */
export async function loadCheckpoints(
  store: Store,
  collectors: readonly Collector[],
  sources: readonly PipelineSource[],
): Promise<Checkpoint[]> {
  const checkpoints: Checkpoint[] = [];
  for (const c of collectors) {
    for (const s of sources.filter(
      (x) => x.kinds.includes(c.kind) && (!c.appliesTo || c.appliesTo(x.id)),
    )) {
      for (const n of [c.name, `${c.name}:backfill`, `${c.name}:reconcile`, `${c.name}:recover`]) {
        const cp = await store.loadCheckpoint(n, s.id);
        if (cp) checkpoints.push(cp);
      }
    }
  }
  return checkpoints;
}
