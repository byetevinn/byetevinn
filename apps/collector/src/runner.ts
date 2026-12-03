import type { Checkpoint, Delta, Store } from '@byetevinn/storage';
import { packCursor, unpackCursor } from './cursor.js';
import type { Budget, CollectResult, Collector, Gap } from './types.js';

export interface RunCtx {
  store: Store;
  budget: Budget;
  now: () => number;
  methodologyVersion: string;
  signal?: AbortSignal | undefined;
}

export interface Outcome {
  status: 'complete' | 'partial' | 'failed';
  delta: Delta[];
  gaps: Gap[];
  /** Sanitized failure/limit code (`budget-exhausted`, `rate-limited`, ...). */
  code?: string;
  pages: number;
}

const DAY_MS = 86_400_000;
const MAX_PAGES = 10_000;
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Only a machine code leaves this function: never upstream messages or payloads. */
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

export function errorCode(e: unknown): string {
  const raw = (e as { kind?: unknown; code?: unknown } | null) ?? {};
  const code = (
    typeof raw.kind === 'string' ? raw.kind : typeof raw.code === 'string' ? raw.code : ''
  )
    .toLowerCase()
    .replace(/_/g, '-');
  return /^[a-z-]{1,32}$/.test(code) ? code : 'error';
}

const base = (
  c: Collector,
  sourceId: string,
  ctx: RunCtx,
): Omit<
  Checkpoint,
  'state' | 'cursor' | 'window' | 'coveredThrough' | 'gaps' | 'lastSuccessAt'
> => ({
  collector: c.name,
  sourceId,
  lastRunAt: iso(ctx.now()),
  schemaVersion: 1,
  methodologyVersion: ctx.methodologyVersion,
});

interface Page {
  res: CollectResult;
  /** Position to persist for resuming (null when the window finished). */
  next: string | null;
}

/**
 * Walks pages of one window. `persist` must commit the page's events together with the checkpoint
 * (one atomic commit), so a checkpoint never moves past events that were not stored.
 */
async function pages(
  ctx: RunCtx,
  c: Collector,
  sourceId: string,
  window: { from: string; to: string },
  start: string | null,
  persist: (p: Page) => Promise<Delta[]>,
): Promise<Outcome> {
  const delta: Delta[] = [];
  const gaps: Gap[] = [];
  let cursor = start;
  for (let n = 0; n < MAX_PAGES; n++) {
    if (ctx.budget.remaining() <= 0)
      return { status: 'partial', delta, gaps, code: 'budget-exhausted', pages: n };
    let res: CollectResult;
    try {
      res = await c.collect({ sourceId, window, cursor, budget: ctx.budget, signal: ctx.signal });
    } catch (e) {
      return { status: 'failed', delta, gaps, code: errorCode(e), pages: n };
    }
    if (res.cursor !== null && res.cursor === cursor)
      return { status: 'failed', delta, gaps, code: 'no-progress', pages: n };
    delta.push(...(await persist({ res, next: res.cursor })));
    gaps.push(...res.gaps);
    cursor = res.cursor;
    if (cursor === null) return { status: 'complete', delta, gaps, pages: n + 1 };
  }
  return { status: 'failed', delta, gaps, code: 'too-many-pages', pages: MAX_PAGES };
}

/** Records the failure keeping the latest persisted resume position (pages already committed stay usable). */
async function failed(
  ctx: RunCtx,
  c: Collector,
  sourceId: string,
  prev: Checkpoint | null,
): Promise<void> {
  const latest = (await ctx.store.loadCheckpoint(c.name, sourceId)) ?? prev;
  await ctx.store.commit({
    checkpoints: [
      {
        ...base(c, sourceId, ctx),
        state: 'failed',
        lastSuccessAt: latest?.lastSuccessAt ?? null,
        cursor: latest?.cursor ?? null,
        window: latest?.window ?? null,
        coveredThrough: latest?.coveredThrough ?? null,
        gaps: latest?.gaps ?? [],
      },
    ],
  });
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

/** Incremental sync: resumes an interrupted window, else starts at the covered edge minus an overlap. */
export async function syncSource(
  ctx: RunCtx,
  c: Collector,
  sourceId: string,
  opts: { initialDays: number; overlapMs: number },
): Promise<Outcome> {
  const prev = await ctx.store.loadCheckpoint(c.name, sourceId);
  const nowIso = iso(ctx.now());
  const resume =
    prev?.state === 'running' || prev?.state === 'failed' ? unpackCursor(prev.cursor) : null;
  const window =
    resume && prev?.window
      ? { from: resume.windowFrom, to: prev.window.to }
      : {
          from: iso(
            prev?.coveredThrough
              ? Date.parse(prev.coveredThrough) - opts.overlapMs
              : ctx.now() - opts.initialDays * DAY_MS,
          ),
          to: nowIso,
        };
  const baseFrom =
    prev?.window?.from && prev.window.from < window.from ? prev.window.from : window.from;
  // Resuming keeps every gap already recorded (earlier pages of this very window included).
  const baseGaps = resume ? (prev?.gaps ?? []) : unresolvedAfter(prev?.gaps ?? [], window);
  let runGaps: Gap[] = [];
  const out = await pages(
    ctx,
    c,
    sourceId,
    window,
    resume?.inner ?? null,
    async ({ res, next }) => {
      const done = next === null;
      runGaps = mergeGaps(runGaps, res.gaps);
      const r = await ctx.store.commit({
        events: await carryOver(ctx.store, res.events),
        remove: res.remove,
        checkpoints: [
          {
            ...base(c, sourceId, ctx),
            state: done ? 'complete' : 'running',
            lastSuccessAt: done ? nowIso : (prev?.lastSuccessAt ?? null),
            cursor: done ? null : packCursor(window.from, next),
            window: { from: baseFrom, to: window.to },
            coveredThrough: done ? window.to : (prev?.coveredThrough ?? null),
            // Cumulative on every page: an interruption never loses the gaps of earlier pages.
            gaps: mergeGaps(baseGaps, runGaps),
          },
        ],
      });
      return r.delta;
    },
  );
  if (out.status === 'failed') await failed(ctx, c, sourceId, prev);
  return out;
}

function monthWindows(from: string, to: string): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  const end = Date.parse(to);
  let start = Date.parse(from);
  while (start <= end) {
    const d = new Date(start);
    const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    out.push({ from: iso(start), to: iso(Math.min(nextMonth - 1000, end)) });
    start = nextMonth;
  }
  return out;
}

/**
 * Resumable historical backfill by monthly window. Completed windows are never re-collected: the
 * checkpoint keeps `coveredThrough`, the interrupted window keeps its page cursor, and gaps stay
 * listed (a backfill with unresolved gaps is never reported as complete).
 */
export async function backfillSource(
  ctx: RunCtx,
  c: Collector,
  sourceId: string,
  range: { from: string; to: string },
): Promise<Outcome & { complete: boolean }> {
  const name = `${c.name}:backfill`;
  const cp = await ctx.store.loadCheckpoint(name, sourceId);
  const bc: Collector = { ...c, name };
  const reusable = cp?.window && cp.window.from <= range.from;
  let covered = reusable ? (cp?.coveredThrough ?? null) : null;
  let gaps: Gap[] = reusable ? (cp?.gaps ?? []) : [];
  const total: Outcome = { status: 'complete', delta: [], gaps: [], pages: 0 };
  const windows = monthWindows(range.from, range.to);
  for (const [i, w] of windows.entries()) {
    if (covered !== null && w.to <= covered) continue;
    const resume = reusable ? unpackCursor(cp?.cursor ?? null) : null;
    const start = resume?.windowFrom === w.from ? resume.inner : null;
    const last = i === windows.length - 1;
    if (start === null && resume?.windowFrom !== w.from) gaps = unresolvedAfter(gaps, w);
    const out = await pages(ctx, bc, sourceId, w, start, async ({ res, next }) => {
      const wdone = next === null;
      gaps = mergeGaps(gaps, res.gaps);
      const r = await ctx.store.commit({
        events: await carryOver(ctx.store, res.events),
        remove: res.remove,
        checkpoints: [
          {
            ...base(bc, sourceId, ctx),
            state: wdone && last ? 'complete' : 'running',
            lastSuccessAt: wdone && last ? iso(ctx.now()) : (cp?.lastSuccessAt ?? null),
            cursor: wdone ? null : packCursor(w.from, next),
            window: { from: range.from, to: range.to },
            coveredThrough: wdone ? w.to : covered,
            gaps,
          },
        ],
      });
      return r.delta;
    });
    total.delta.push(...out.delta);
    total.pages += out.pages;
    if (out.status !== 'complete') {
      if (out.status === 'failed') await failed(ctx, bc, sourceId, cp);
      return {
        ...total,
        status: out.status,
        ...(out.code && { code: out.code }),
        gaps,
        complete: false,
      };
    }
    covered = w.to;
  }
  return { ...total, gaps, complete: gaps.length === 0 };
}
