import { z } from 'zod';
import type { CallOptions, GithubClient } from '../requests/client.js';

const PER_PAGE = 100;

/** Fetches every page of a REST list endpoint (array responses) until a short page. */
export async function paginate<T>(
  client: GithubClient,
  url: string,
  params: Record<string, unknown>,
  item: z.ZodType<T>,
  opts: CallOptions & { maxPages?: number } = {},
): Promise<T[]> {
  const out: T[] = [];
  const maxPages = opts.maxPages ?? 1000;
  for (let page = 1; page <= maxPages; page++) {
    const res = await client.rest(
      url,
      { ...params, per_page: PER_PAGE, page },
      z.array(item),
      opts,
    );
    out.push(...res.data);
    if (res.data.length < PER_PAGE) return out;
  }
  return out;
}
