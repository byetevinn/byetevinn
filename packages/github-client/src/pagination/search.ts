import { z } from 'zod';
import type { CallOptions, GithubClient } from '../requests/client.js';
import { GithubError } from '../diagnostics/errors.js';
import {
  formatRange,
  iso,
  splitTimeRange,
  validateDayRange,
  type DayRange,
  type TimeRange,
} from './search-range.js';

export { type DayRange } from './search-range.js';

/** The Search API returns at most 1000 results per query. */
export const SEARCH_CAP = 1000;
const PER_PAGE = 100;

export type GapReason =
  | 'cap-exceeded'
  | 'incomplete-results'
  | 'pagination-short'
  | 'changed-during-pagination'
  | 'partial-failure'
  | 'coverage-mismatch'
  | 'fallback-incomplete'
  | 'budget-exhausted';

/** Explicit coverage hole: results for this range must never be presented as complete. */
export interface CoverageGap {
  from: string;
  to: string;
  reason: GapReason;
}

export interface SearchResult<T> {
  items: T[];
  gaps: CoverageGap[];
  complete: boolean;
  /** Logical Search requests spent against the budget (retries of incomplete pages included). */
  requests: number;
  /** Requests actually sent by the transport, including automatic retries (telemetry delta). */
  transportRequests: number;
}

export interface SearchOptions<T> extends CallOptions {
  /** Identity of an item for cross-partition dedupe. */
  keyOf: (item: T) => string;
  /** Re-queries of an `incomplete_results` page before declaring a gap. */
  incompleteRetries?: number;
  /** Maximum logical Search requests for the whole call (integer >= 1; checked before every request). */
  maxRequests?: number;
  /** Source partitions (e.g. `repo:o/r`) tried when one second still exceeds the cap. */
  fallbackQualifiers?: string[];
  dateField?: string;
}

/** Thrown for failures that make continuing pointless; carries what was already collected. */
export class SearchInterruptedError<T> extends Error {
  constructor(
    readonly kind: string,
    readonly partial: SearchResult<T>,
  ) {
    super(`Search interrupted: ${kind}`);
    this.name = 'SearchInterruptedError';
  }
}

const FATAL = new Set(['rate-limited', 'unauthorized', 'forbidden', 'aborted']);
const DEFAULT_BUDGET = 500;
const MAX_RETRIES = 5;

interface Ctx<T> {
  client: GithubClient;
  url: string;
  baseQuery: string;
  item: z.ZodType<T>;
  opts: SearchOptions<T>;
  items: Map<string, T>;
  gaps: CoverageGap[];
  requests: number;
  budget: number;
  retries: number;
}

interface PageRes<T> {
  total: number;
  incomplete: boolean;
  items: T[];
}

interface QueryRun {
  total: number;
  keys: Set<string>;
  clean: boolean;
}

const gapOf = (r: TimeRange, reason: GapReason): CoverageGap => ({
  from: iso(r.fromMs),
  to: iso(r.toMs),
  reason,
});

/** Single choke point for every request: pages, retries and fallbacks. */
function take<T>(ctx: Ctx<T>): boolean {
  if (ctx.requests >= ctx.budget) return false;
  ctx.requests++;
  return true;
}

async function fetchRaw<T>(ctx: Ctx<T>, q: string, n: number): Promise<PageRes<T>> {
  const schema = z.object({
    total_count: z.number(),
    incomplete_results: z.boolean(),
    items: z.array(ctx.item),
  });
  const res = await ctx.client.rest(ctx.url, { q, per_page: PER_PAGE, page: n }, schema, ctx.opts);
  return {
    total: res.data.total_count,
    incomplete: res.data.incomplete_results,
    items: res.data.items,
  };
}

const expectedOnPage = (total: number, n: number): number =>
  Math.max(0, Math.min(PER_PAGE, Math.min(total, SEARCH_CAP) - (n - 1) * PER_PAGE));

/** Fetches one page with bounded retries for incomplete or short pages (any page, not only #1). */
async function fetchPage<T>(
  ctx: Ctx<T>,
  q: string,
  n: number,
  range: TimeRange,
): Promise<{ res: PageRes<T>; ok: boolean } | null> {
  let last: { res: PageRes<T>; reason: GapReason } | undefined;
  for (let attempt = 0; attempt <= ctx.retries; attempt++) {
    if (!take(ctx)) {
      ctx.gaps.push(gapOf(range, 'budget-exhausted'));
      return last ? { res: last.res, ok: false } : null;
    }
    const res = await fetchRaw(ctx, q, n);
    const reason: GapReason | null = res.incomplete
      ? 'incomplete-results'
      : res.items.length < expectedOnPage(res.total, n)
        ? 'pagination-short'
        : null;
    if (!reason) return { res, ok: true };
    last = { res, reason };
  }
  ctx.gaps.push(gapOf(range, last!.reason));
  return { res: last!.res, ok: false };
}

/** Reads one query; skips pages 2..N when the total exceeds the cap and the caller will split. */
async function runQuery<T>(
  ctx: Ctx<T>,
  q: string,
  range: TimeRange,
  readAll: boolean,
): Promise<QueryRun | null> {
  const keys = new Set<string>();
  const absorb = (items: T[]): void => {
    for (const it of items) {
      const k = ctx.opts.keyOf(it);
      keys.add(k);
      ctx.items.set(k, it);
    }
  };
  const first = await fetchPage(ctx, q, 1, range);
  if (!first) return null;
  absorb(first.res.items);
  const total = first.res.total;
  let clean = first.ok;
  if (total > SEARCH_CAP && !readAll) return { total, keys, clean };
  const pages = Math.ceil(Math.min(total, SEARCH_CAP) / PER_PAGE);
  for (let n = 2; n <= pages; n++) {
    const next = await fetchPage(ctx, q, n, range);
    if (!next) return { total, keys, clean: false };
    absorb(next.res.items);
    if (!next.ok) clean = false;
    if (next.res.total !== total) {
      ctx.gaps.push(gapOf(range, 'changed-during-pagination'));
      clean = false;
    }
    if (!next.ok && next.res.items.length === 0) break;
  }
  // Duplicates inside one query shrink coverage even when every page looked full.
  if (clean && keys.size < Math.min(total, SEARCH_CAP)) {
    ctx.gaps.push(gapOf(range, 'coverage-mismatch'));
    clean = false;
  }
  return { total, keys, clean };
}

async function partition<T>(ctx: Ctx<T>, range: TimeRange): Promise<void> {
  const dateField = ctx.opts.dateField ?? 'created';
  const q = `${ctx.baseQuery} ${dateField}:${formatRange(range)}`;
  try {
    const run = await runQuery(ctx, q, range, false);
    if (!run) return;
    if (run.total <= SEARCH_CAP) return;
    const halves = splitTimeRange(range);
    if (halves) {
      await partition(ctx, halves[0]);
      await partition(ctx, halves[1]);
      return;
    }
    await fallback(ctx, range, dateField, run.total);
  } catch (e) {
    if (!(e instanceof GithubError)) throw e;
    ctx.gaps.push(gapOf(range, 'partial-failure'));
    if (FATAL.has(e.kind)) throw new SearchInterruptedError(e.kind, snapshot(ctx));
  }
}

/**
 * One second still holds more than the cap: split by source qualifiers. Coverage is only proven
 * when the union of unique items found reaches the range total; qualifiers are expected to be
 * disjoint sources, and overlap never inflates the union.
 */
async function fallback<T>(
  ctx: Ctx<T>,
  range: TimeRange,
  dateField: string,
  total: number,
): Promise<void> {
  const qualifiers = ctx.opts.fallbackQualifiers ?? [];
  if (qualifiers.length === 0) return void ctx.gaps.push(gapOf(range, 'cap-exceeded'));
  const union = new Set<string>();
  for (const qualifier of qualifiers) {
    const q = `${ctx.baseQuery} ${qualifier} ${dateField}:${formatRange(range)}`;
    const run = await runQuery(ctx, q, range, true);
    if (!run) return; // budget exhausted: gap already recorded
    run.keys.forEach((k) => union.add(k));
    if (run.total > SEARCH_CAP) ctx.gaps.push(gapOf(range, 'cap-exceeded'));
  }
  if (union.size < total) ctx.gaps.push(gapOf(range, 'fallback-incomplete'));
}

function snapshot<T>(ctx: Ctx<T>, transportStart = 0): SearchResult<T> {
  const gaps = ctx.gaps;
  return {
    items: [...ctx.items.values()],
    gaps,
    complete: gaps.length === 0,
    requests: ctx.requests,
    transportRequests: ctx.client.telemetry().requests - transportStart,
  };
}

function validateOptions<T>(opts: SearchOptions<T>): { budget: number; retries: number } {
  const budget = opts.maxRequests ?? DEFAULT_BUDGET;
  const retries = opts.incompleteRetries ?? 2;
  if (!Number.isInteger(budget) || budget < 1) throw new RangeError('Invalid maxRequests');
  if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) {
    throw new RangeError('Invalid incompleteRetries');
  }
  return { budget, retries };
}

/**
 * Exhaustive Search with explicit coverage: ranges are halved (down to one second) whenever a
 * query would exceed the 1000-result cap; results are deduplicated across partitions; anything
 * truncated, incomplete or failed is reported in `gaps`, never silently dropped.
 */
export async function searchPartitioned<T>(
  client: GithubClient,
  url: string,
  baseQuery: string,
  range: DayRange,
  item: z.ZodType<T>,
  opts: SearchOptions<T>,
): Promise<SearchResult<T>> {
  const { budget, retries } = validateOptions(opts);
  const timeRange = validateDayRange(range);
  const start = client.telemetry().requests;
  const ctx: Ctx<T> = {
    client,
    url,
    baseQuery,
    item,
    opts,
    items: new Map(),
    gaps: [],
    requests: 0,
    budget,
    retries,
  };
  try {
    await partition(ctx, timeRange);
  } catch (e) {
    if (e instanceof SearchInterruptedError) {
      throw new SearchInterruptedError(e.kind, snapshot(ctx, start));
    }
    throw e;
  }
  return snapshot(ctx, start);
}
