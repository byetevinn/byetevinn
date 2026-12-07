export interface PublicOfficialResult {
  verified: boolean;
  days: ReadonlyMap<string, number>;
  reason?: string;
}

export type PublicHtmlFetcher = (url: string) => Promise<{ ok: boolean; text: string }>;

const defaultFetcher: PublicHtmlFetcher = async (url) => {
  const res = await fetch(url, {
    method: 'GET',
    credentials: 'omit',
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
