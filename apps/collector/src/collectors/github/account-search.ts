import { z } from 'zod';
import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { Budget, CollectResult, Gap } from '../types.js';

export interface SearchSlice {
  kind: string;
  from: string;
  to: string;
  page: number;
}

const MAX_RESULTS = 900;
const HARD_CAP = 1000;
const PER_PAGE = 100;
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

export const packSearchCursor = (stack: readonly SearchSlice[]): string | null =>
  stack.length === 0 ? null : JSON.stringify(stack);

export function unpackSearchCursor(
  cursor: string | null,
  initial: readonly SearchSlice[],
): SearchSlice[] {
  if (!cursor) return [...initial];
  try {
    const parsed = z
      .array(
        z.object({
          kind: z.string(),
          from: z.string(),
          to: z.string(),
          page: z.number().int().min(1),
        }),
      )
      .parse(JSON.parse(cursor));
    return parsed.length > 0 ? parsed : [...initial];
  } catch {
    return [...initial];
  }
}

/** Splits `[from, to]` into two contiguous whole-second sub-windows, or `null` if <= 1 s. */
export function splitIsoRange(from: string, to: string): [string, string] | null {
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b - a <= 1000) return null;
  const mid = Math.floor((a + b) / 2000) * 1000;
  if (mid <= a || mid + 1000 > b) return null;
  return [iso(mid), iso(mid + 1000)];
}

const IsoOffset = z.iso.datetime({ offset: true });

export const IssueSearchSchema = z.object({
  total_count: z.number().int().min(0),
  incomplete_results: z.boolean(),
  items: z.array(
    z.object({
      id: z.number(),
      number: z.number().int().positive(),
      repository_url: z.string(),
      created_at: IsoOffset,
      updated_at: IsoOffset,
      closed_at: IsoOffset.nullable().optional(),
      user: z.object({ login: z.string() }).nullable(),
      pull_request: z.object({ merged_at: IsoOffset.nullable().optional() }).optional(),
    }),
  ),
});

export const ReviewsListSchema = z.array(
  z.object({
    id: z.number(),
    state: z.string().optional(),
    submitted_at: IsoOffset.nullable().optional(),
    user: z.object({ login: z.string() }).nullable(),
  }),
);

export const CommitSearchSchema = z.object({
  total_count: z.number().int().min(0),
  incomplete_results: z.boolean(),
  items: z.array(
    z.object({
      sha: z.string(),
      commit: z.object({ author: z.object({ date: IsoOffset }) }),
      author: z.object({ login: z.string() }).nullable(),
      committer: z.object({ login: z.string() }).nullable(),
      repository: z.object({ full_name: z.string(), private: z.boolean().optional() }).optional(),
    }),
  ),
});

export const toUtcIso = (ts: string): string => iso(Date.parse(ts));

/** Builds a classified PR event for `account-prs` without duplicating slice branching. */
export function toPrAccountEvent(
  sliceKind: string,
  sourceId: string,
  item: z.infer<typeof IssueSearchSchema>['items'][number],
  sourceClass: NormalizedEvent['sourceClass'],
  sourceRef: string | undefined,
  eventIdFn: (k: NormalizedEvent['kind'], s: string, n: number) => string,
): NormalizedEvent | null {
  const mergedAt = item.pull_request?.merged_at ?? null;
  const base = {
    sourceId,
    sourceClass,
    ...(sourceRef && { sourceRef }),
    updatedAt: item.updated_at,
  };
  if (sliceKind === 'created') {
    return {
      id: eventIdFn('pr.created', sourceId, item.id),
      kind: 'pr.created',
      occurredAt: item.created_at,
      ...base,
      ...(mergedAt ? { mergedAt } : {}),
    };
  }
  if (sliceKind === 'merged' && mergedAt) {
    return {
      id: eventIdFn('pr.merged.authored', sourceId, item.id),
      kind: 'pr.merged.authored',
      occurredAt: mergedAt,
      ...base,
      cycleSeconds: cycleSec(item.created_at, mergedAt),
    };
  }
  if (sliceKind === 'closed-unmerged' && item.closed_at && !mergedAt) {
    return {
      id: eventIdFn('pr.closed-unmerged.authored', sourceId, item.id),
      kind: 'pr.closed-unmerged.authored',
      occurredAt: item.closed_at,
      ...base,
    };
  }
  return null;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true },
    );
  });
}

export const repoFullNameFromApiUrl = (url: string): string | undefined =>
  /\/repos\/([^/]+\/[^/]+)$/.exec(url)?.[1];

export const cycleSec = (from: string, to: string): number =>
  Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

export interface SearchPageOpts<T> {
  client: GithubClient;
  url: string;
  buildQuery: (slice: SearchSlice) => string;
  stack: SearchSlice[];
  schema: z.ZodType<{ total_count: number; incomplete_results: boolean; items: T[] }>;
  budget: Budget;
  signal?: AbortSignal | undefined;
  onItems: (
    slice: SearchSlice,
    items: readonly T[],
  ) =>
    | Promise<{ events: NormalizedEvent[]; observedIds?: string[]; gaps: Gap[] }>
    | { events: NormalizedEvent[]; observedIds?: string[]; gaps: Gap[] };
}

/** Executes one adaptive-windowed GitHub Search step, returning a deterministic resumable cursor. */
export async function stepSearchWindow<T>(opts: SearchPageOpts<T>): Promise<CollectResult> {
  const stack = [...opts.stack];
  const slice = stack.pop();
  if (!slice) return { events: [], remove: [], gaps: [], cursor: null };
  if (opts.budget.remaining() <= 0) {
    stack.push(slice);
    return {
      events: [],
      remove: [],
      gaps: [],
      cursor: packSearchCursor(stack),
      pausedByBudget: true,
    };
  }
  let data: { total_count: number; incomplete_results: boolean; items: T[] };
  let headers: Record<string, string> = {};
  try {
    const res = await opts.client.rest(
      opts.url,
      { q: opts.buildQuery(slice), per_page: PER_PAGE, page: slice.page },
      opts.schema,
      { signal: opts.signal },
    );
    data = res.data;
    headers = res.headers;
  } catch (e) {
    if (
      e instanceof GithubError &&
      (e.kind === 'budget-exhausted' || e.kind === 'rate-limited' || e.status === 403)
    ) {
      stack.push(slice);
      return {
        events: [],
        remove: [],
        gaps: [],
        cursor: packSearchCursor(stack),
        pausedByBudget: true,
      };
    }
    throw e;
  }
  const gaps: Gap[] = [];
  if (slice.page === 1 && (data.total_count > MAX_RESULTS || data.incomplete_results)) {
    const split = splitIsoRange(slice.from, slice.to);
    if (split) {
      const [leftEnd, rightStart] = split;
      stack.push({ kind: slice.kind, from: rightStart, to: slice.to, page: 1 });
      stack.push({ kind: slice.kind, from: slice.from, to: leftEnd, page: 1 });
      return { events: [], remove: [], gaps: [], cursor: packSearchCursor(stack) };
    }
    gaps.push({
      from: slice.from,
      to: slice.to,
      reason: data.incomplete_results ? 'incomplete-results' : 'search-limit',
    });
  }
  const out = await opts.onItems(slice, data.items);
  gaps.push(...out.gaps);
  const ceiling = Math.min(data.total_count, HARD_CAP);
  if (slice.page * PER_PAGE < ceiling && data.items.length > 0) {
    stack.push({ ...slice, page: slice.page + 1 });
  }
  if (stack.length > 0) {
    if (
      headers['x-ratelimit-remaining'] !== undefined &&
      Number(headers['x-ratelimit-remaining']) <= 2 &&
      headers['x-ratelimit-reset'] !== undefined
    ) {
      const waitMs = Math.min(
        65_000,
        Math.max(0, Number(headers['x-ratelimit-reset']) * 1000 - Date.now() + 1000),
      );
      await sleepAbortable(waitMs, opts.signal);
    } else if (headers['x-ratelimit-limit'] === '30') {
      const rem = Number(headers['x-ratelimit-remaining']);
      const delayMs = Number.isFinite(rem) && rem > 10 ? 250 : 3100;
      await sleepAbortable(delayMs, opts.signal);
    }
  }
  return {
    events: out.events,
    ...(out.observedIds?.length && { observedIds: out.observedIds }),
    remove: [],
    gaps,
    cursor: packSearchCursor(stack),
  };
}
