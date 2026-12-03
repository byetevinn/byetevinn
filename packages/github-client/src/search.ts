import { z } from 'zod';
import type { CallOptions, GithubClient } from './client.js';
import { GithubError } from './errors.js';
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
}

export interface SearchOptions<T> extends CallOptions {
  /** Identity of an item for cross-partition dedupe. */
  keyOf: (item: T) => string;
  /** Re-queries of an `incomplete_results` page before declaring a gap. */
  incompleteRetries?: number;
  /** Maximum Search requests for the whole call (bounds partitioning). */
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
}

const gapOf = (r: TimeRange, reason: GapReason): CoverageGap => ({
  from: iso(r.fromMs),
  to: iso(r.toMs),
  reason,
});

async function page<T>(
  ctx: Ctx<T>,
  q: string,
  n: number,
): Promise<{ total: number; incomplete: boolean; items: T[] }> {
  ctx.requests++;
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

function add<T>(ctx: Ctx<T>, items: T[]): void {
  for (const it of items) ctx.items.set(ctx.opts.keyOf(it), it);
}

/** Reads pages 2..N of one query, recording gaps for short pages and shifting totals. */
async function readRest<T>(
  ctx: Ctx<T>,
  q: string,
  range: TimeRange,
  first: { total: number },
): Promise<void> {
  const pages = Math.ceil(Math.min(first.total, SEARCH_CAP) / PER_PAGE);
  for (let n = 2; n <= pages; n++) {
    if (ctx.requests >= ctx.budget) return void ctx.gaps.push(gapOf(range, 'budget-exhausted'));
    const res = await page(ctx, q, n);
    add(ctx, res.items);
    if (res.total !== first.total) ctx.gaps.push(gapOf(range, 'changed-during-pagination'));
    if (res.items.length < PER_PAGE && n < pages) {
      ctx.gaps.push(gapOf(range, 'pagination-short'));
      return;
    }
  }
}

async function firstPage<T>(ctx: Ctx<T>, q: string, range: TimeRange) {
  const retries = ctx.opts.incompleteRetries ?? 2;
  for (let attempt = 0; ; attempt++) {
    const res = await page(ctx, q, 1);
    if (!res.incomplete) return res;
    if (attempt >= retries || ctx.requests >= ctx.budget) {
      ctx.gaps.push(gapOf(range, 'incomplete-results'));
      return res;
    }
  }
}

async function runQuery<T>(ctx: Ctx<T>, q: string, range: TimeRange): Promise<number> {
  const res = await firstPage(ctx, q, range);
  add(ctx, res.items);
  await readRest(ctx, q, range, res);
  return res.total;
}

async function partition<T>(ctx: Ctx<T>, range: TimeRange): Promise<void> {
  if (ctx.requests >= ctx.budget) return void ctx.gaps.push(gapOf(range, 'budget-exhausted'));
  const dateField = ctx.opts.dateField ?? 'created';
  const q = `${ctx.baseQuery} ${dateField}:${formatRange(range)}`;
  try {
    const total = await runQuery(ctx, q, range);
    if (total <= SEARCH_CAP) return;
    const halves = splitTimeRange(range);
    if (halves) {
      await partition(ctx, halves[0]);
      await partition(ctx, halves[1]);
      return;
    }
    await fallback(ctx, range, dateField);
  } catch (e) {
    if (!(e instanceof GithubError)) throw e;
    if (FATAL.has(e.kind)) {
      ctx.gaps.push(gapOf(range, 'partial-failure'));
      throw new SearchInterruptedError(e.kind, snapshot(ctx));
    }
    ctx.gaps.push(gapOf(range, 'partial-failure'));
  }
}

/** One second still holds more than the cap: split by source qualifiers if any, else a gap. */
async function fallback<T>(ctx: Ctx<T>, range: TimeRange, dateField: string): Promise<void> {
  const qualifiers = ctx.opts.fallbackQualifiers ?? [];
  if (qualifiers.length === 0) return void ctx.gaps.push(gapOf(range, 'cap-exceeded'));
  for (const qualifier of qualifiers) {
    const q = `${ctx.baseQuery} ${qualifier} ${dateField}:${formatRange(range)}`;
    const total = await runQuery(ctx, q, range);
    if (total > SEARCH_CAP) ctx.gaps.push(gapOf(range, 'cap-exceeded'));
  }
}

function snapshot<T>(ctx: Ctx<T>): SearchResult<T> {
  const gaps = ctx.gaps;
  return { items: [...ctx.items.values()], gaps, complete: gaps.length === 0 };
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
  const ctx: Ctx<T> = {
    client,
    url,
    baseQuery,
    item,
    opts,
    items: new Map(),
    gaps: [],
    requests: 0,
    budget: opts.maxRequests ?? 500,
  };
  await partition(ctx, validateDayRange(range));
  return snapshot(ctx);
}
