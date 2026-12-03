import { z } from 'zod';
import type { CallOptions, GithubClient } from './client.js';

/** The Search API returns at most 1000 results per query. */
export const SEARCH_CAP = 1000;
const PER_PAGE = 100;
const DAY_MS = 86_400_000;

export interface DayRange {
  /** Inclusive UTC dates, `YYYY-MM-DD`. */
  from: string;
  to: string;
}

export interface SearchResult<T> {
  items: T[];
  /** Days (single-day partitions) whose total exceeded the cap and were truncated. */
  truncatedDays: string[];
}

const toDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const toMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

export function splitRange(r: DayRange): [DayRange, DayRange] | null {
  const a = toMs(r.from);
  const b = toMs(r.to);
  if (a >= b) return null;
  const mid = a + Math.floor((b - a) / DAY_MS / 2) * DAY_MS;
  return [
    { from: r.from, to: toDay(mid) },
    { from: toDay(mid + DAY_MS), to: r.to },
  ];
}

/**
 * Runs `qualifier + created:from..to` searches, recursively halving the range whenever the
 * total would exceed the 1000-result cap, so that coverage stays complete.
 */
export async function searchPartitioned<T>(
  client: GithubClient,
  url: string,
  baseQuery: string,
  range: DayRange,
  item: z.ZodType<T>,
  dateField: string = 'created',
  opts: CallOptions = {},
): Promise<SearchResult<T>> {
  const q = `${baseQuery} ${dateField}:${range.from}..${range.to}`;
  const schema = z.object({ total_count: z.number(), items: z.array(item) });
  const first = await client.rest(url, { q, per_page: PER_PAGE, page: 1 }, schema, opts);
  const total = first.data.total_count;

  if (total > SEARCH_CAP) {
    const halves = splitRange(range);
    if (halves) {
      const [left, right] = (await Promise.all(
        halves.map((h) => searchPartitioned(client, url, baseQuery, h, item, dateField, opts)),
      )) as [SearchResult<T>, SearchResult<T>];
      return {
        items: [...left.items, ...right.items],
        truncatedDays: [...left.truncatedDays, ...right.truncatedDays],
      };
    }
  }

  const items = [...first.data.items];
  const pages = Math.ceil(Math.min(total, SEARCH_CAP) / PER_PAGE);
  for (let page = 2; page <= pages; page++) {
    const res = await client.rest(url, { q, per_page: PER_PAGE, page }, schema, opts);
    items.push(...res.data.items);
  }
  return { items, truncatedDays: total > SEARCH_CAP ? [range.from] : [] };
}
