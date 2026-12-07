import type { NormalizedEvent } from '@byetevinn/collection';
import type { CollectRequest, CollectResult, Collector, Gap } from '../types.js';

export interface PublicOfficialResult {
  verified: boolean;
  days: ReadonlyMap<string, number>;
  reason?: string;
}

export type PublicHtmlFetcher = (url: string) => Promise<{ ok: boolean; text: string }>;

const MAX_PUBLIC_YEARS = 6;

const defaultFetcher: PublicHtmlFetcher = async (url) => {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'omit',
    signal: AbortSignal.timeout(10_000),
    headers: { Accept: 'text/html', 'User-Agent': 'byetevinn-public-verifier' },
  });
  return { ok: res.ok, text: res.ok ? await res.text() : '' };
};

/**
 * Parses GitHub's unauthenticated contribution calendar HTML (`<td data-date="..." id="...">` paired
 * with `<tool-tip for="...">N contributions on ...</tool-tip>`) into a `YYYY-MM-DD -> count` map.
 */
export function parsePublicContributionCalendar(html: string): Map<string, number> {
  const idToDate = new Map<string, string>();
  const tdRe = /<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*\bid="([^"]+)"[^>]*>/g;
  for (const m of html.matchAll(tdRe)) {
    idToDate.set(m[2]!, m[1]!);
  }
  if (idToDate.size === 0) {
    const tdAltRe = /<td\b[^>]*\bid="([^"]+)"[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g;
    for (const m of html.matchAll(tdAltRe)) {
      idToDate.set(m[1]!, m[2]!);
    }
  }
  const days = new Map<string, number>();
  const tipRe = /<tool-tip\b[^>]*\bfor="([^"]+)"[^>]*>([^<]+)<\/tool-tip>/g;
  for (const m of html.matchAll(tipRe)) {
    const date = idToDate.get(m[1]!);
    if (!date) continue;
    const text = m[2]!.trim();
    if (/^No contributions\b/i.test(text)) {
      days.set(date, 0);
      continue;
    }
    const countMatch = /^([\d,]+)\s+contributions?\b/i.exec(text);
    if (countMatch) {
      days.set(date, Number(countMatch[1]!.replaceAll(',', '')));
    }
  }
  return days;
}

/**
 * Verifies point-by-point equivalence between private/authenticated `official` day counts and
 * GitHub's public unauthenticated `/users/<login>/contributions` calendar. Fails closed on any
 * missing day, mismatch, incomplete fetch, or network error.
 */
export async function verifyOfficialAgainstPublicCalendar(opts: {
  login: string;
  authenticatedDays: ReadonlyMap<string, number>;
  fromDay: string;
  toDay: string;
  fetcher?: PublicHtmlFetcher;
}): Promise<PublicOfficialResult> {
  if (!opts.login || opts.fromDay > opts.toDay || opts.authenticatedDays.size === 0) {
    return { verified: false, days: new Map(), reason: 'empty-or-invalid-range' };
  }
  const fetchHtml = opts.fetcher ?? defaultFetcher;
  const publicDays = new Map<string, number>();
  const startYear = Number(opts.fromDay.slice(0, 4));
  const endYear = Number(opts.toDay.slice(0, 4));
  try {
    for (let y = startYear; y <= endYear; y++) {
      const from = y === startYear ? opts.fromDay : `${y}-01-01`;
      const to = y === endYear ? opts.toDay : `${y}-12-31`;
      const url = `https://github.com/users/${encodeURIComponent(opts.login)}/contributions?from=${from}&to=${to}`;
      const res = await fetchHtml(url);
      if (!res.ok) {
        return { verified: false, days: publicDays, reason: 'public-fetch-failed' };
      }
      const parsed = parsePublicContributionCalendar(res.text);
      if (parsed.size === 0) {
        return { verified: false, days: publicDays, reason: 'public-parse-empty' };
      }
      for (const [d, c] of parsed) {
        if (d >= opts.fromDay && d <= opts.toDay) publicDays.set(d, c);
      }
    }
  } catch {
    return { verified: false, days: publicDays, reason: 'public-fetch-error' };
  }

  for (const [day, pubCount] of publicDays) {
    const authCount = opts.authenticatedDays.get(day) ?? 0;
    if (pubCount !== authCount) {
      return { verified: false, days: publicDays, reason: 'public-auth-mismatch' };
    }
  }
  for (const [day, authCount] of opts.authenticatedDays) {
    if (day < opts.fromDay || day > opts.toDay) continue;
    const pubCount = publicDays.get(day);
    if (pubCount === undefined || pubCount !== authCount) {
      return { verified: false, days: publicDays, reason: 'auth-day-missing-in-public' };
    }
  }
  return { verified: true, days: publicDays };
}

/** Builds a pipeline verifier callback; returns `{ verified: false }` when running under a fake transport without a public fetcher. */
export function createOfficialVerifier(
  login: string,
  hasFakeTransport: boolean,
  fetcher?: PublicHtmlFetcher,
) {
  return async (
    days: ReadonlyMap<string, number>,
    cov: { from: string | null; to: string | null },
  ): Promise<{ verified: boolean }> => {
    if (!cov.from || !cov.to || (hasFakeTransport && !fetcher)) return { verified: false };
    const res = await verifyOfficialAgainstPublicCalendar({
      login,
      authenticatedDays: days,
      fromDay: cov.from,
      toDay: cov.to,
      ...(fetcher && { fetcher }),
    });
    return { verified: res.verified };
  };
}

/**
 * Direct unauthenticated public calendar collector: fetches `/users/<login>/contributions`
 * without credentials, prioritizing recent windows (up to `MAX_PUBLIC_YEARS` per run). Missing or
 * failed windows become explicit `gaps` (partial/unavailable coverage) without blocking other metrics.
 */
export function publicOfficialCollector(
  targetLogin: string,
  fetcher?: PublicHtmlFetcher,
): Collector {
  return {
    name: 'github-official-public',
    kind: 'official',
    kinds: ['contribution.official'],
    async collect(req: CollectRequest): Promise<CollectResult> {
      const fromDay = req.window.from.slice(0, 10);
      const toDay = req.window.to.slice(0, 10);
      const fetchHtml = fetcher ?? defaultFetcher;
      const startYear = Number(fromDay.slice(0, 4));
      const endYear = Number(toDay.slice(0, 4));
      const byDay = new Map<string, number>();
      const remove: Array<{ id: string; occurredAt: string }> = [];
      const gaps: Gap[] = [];

      let fetchedYears = 0;
      for (let y = endYear; y >= startYear; y--) {
        if (req.signal?.aborted || fetchedYears >= MAX_PUBLIC_YEARS) {
          gaps.push({
            from: `${startYear}-01-01T00:00:00Z`,
            to: `${y}-12-31T23:59:59Z`,
            reason: 'public-official-budget',
          });
          break;
        }
        fetchedYears++;
        const from = y === startYear ? fromDay : `${y}-01-01`;
        const to = y === endYear ? toDay : `${y}-12-31`;
        const url = `https://github.com/users/${encodeURIComponent(targetLogin)}/contributions?from=${from}&to=${to}`;
        try {
          const res = await fetchHtml(url);
          const parsed = res.ok
            ? parsePublicContributionCalendar(res.text)
            : new Map<string, number>();
          if (!res.ok || parsed.size === 0) {
            gaps.push({
              from: `${from}T00:00:00Z`,
              to: `${to}T23:59:59Z`,
              reason: 'public-official-unavailable',
            });
            continue;
          }
          for (const [d, c] of parsed) {
            if (d < fromDay || d > toDay) continue;
            if (c > 0) byDay.set(d, c);
            else
              remove.push({
                id: `contribution.official:${req.sourceId}:${d}`,
                occurredAt: `${d}T12:00:00Z`,
              });
          }
        } catch {
          gaps.push({
            from: `${from}T00:00:00Z`,
            to: `${to}T23:59:59Z`,
            reason: 'public-official-error',
          });
        }
      }

      const events: NormalizedEvent[] = [...byDay.entries()].map(([date, count]) => {
        const at = `${date}T12:00:00Z`;
        return {
          id: `contribution.official:${req.sourceId}:${date}`,
          kind: 'contribution.official',
          occurredAt: at,
          updatedAt: at,
          sourceId: req.sourceId,
          day: date,
          count,
        };
      });
      return { events, remove, cursor: null, gaps };
    },
  };
}
