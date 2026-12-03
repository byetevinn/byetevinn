import { z } from 'zod';
import type { GithubClient } from '@byetevinn/github-client';

/** Initial analysed identity. Configuration, never inferred from the credential. */
export const DEFAULT_TARGET_LOGIN = 'byetevinn';

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

export type IdentityErrorCode =
  'INVALID_TARGET' | 'TARGET_NOT_FOUND' | 'TARGET_MISMATCH' | 'INVALID_RANGE';

/** Identity problems are never swallowed or "fixed" by using the authenticated user instead. */
export class IdentityError extends Error {
  constructor(readonly code: IdentityErrorCode) {
    super(`Identity check failed: ${code}`);
    this.name = 'IdentityError';
  }
}

const QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) {
  viewer { login }
  user(login: $login) {
    login
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions totalPullRequestContributions
      totalPullRequestReviewContributions totalIssueContributions
      restrictedContributionsCount
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
  }
  rateLimit { cost }
}`;

const Collection = z.object({
  totalCommitContributions: z.number(),
  totalPullRequestContributions: z.number(),
  totalPullRequestReviewContributions: z.number(),
  totalIssueContributions: z.number(),
  restrictedContributionsCount: z.number(),
  contributionCalendar: z.object({
    totalContributions: z.number(),
    weeks: z.array(
      z.object({
        contributionDays: z.array(z.object({ date: z.string(), contributionCount: z.number() })),
      }),
    ),
  }),
});

const Schema = z.object({
  viewer: z.object({ login: z.string() }),
  user: z.object({ login: z.string(), contributionsCollection: Collection }).nullable(),
  rateLimit: z.object({ cost: z.number() }).optional(),
});

export interface OfficialWindow {
  from: string;
  to: string;
  commits: number;
  pullRequests: number;
  reviews: number;
  issues: number;
  /**
   * Anonymous count of contributions in restricted sources. `null` = unavailable (never zero):
   * only the owner's own credential reliably exposes it.
   */
  restricted: number | null;
  total: number;
  days: Array<{ date: string; count: number }>;
}

export interface OfficialCollection {
  target: string;
  /** Identity bound to the credential (private state only, never published). */
  authenticated: string;
  /** `self`: credential belongs to the target; `other`: public data of the target only. */
  accessMode: 'self' | 'other';
  windows: OfficialWindow[];
}

/** GraphQL accepts at most one year per query; windows are contiguous and non-overlapping. */
export function yearWindows(fromIso: string, toIso: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let start = Date.parse(fromIso);
  const end = Date.parse(toIso);
  if (Number.isNaN(start) || Number.isNaN(end) || start >= end)
    throw new IdentityError('INVALID_RANGE');
  while (start < end) {
    const next = new Date(start);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    const stop = Math.min(next.getTime() - 1000, end);
    out.push([new Date(start).toISOString(), new Date(stop).toISOString()]);
    start = stop + 1000;
  }
  return out;
}

export interface CollectOptions {
  targetLogin?: string;
  /** Upper bound for the analysed span (defaults to the real clock). */
  now?: () => number;
}

export async function fetchOfficialContributions(
  client: GithubClient,
  fromIso: string,
  toIso: string,
  options: CollectOptions = {},
): Promise<OfficialCollection> {
  const target = options.targetLogin ?? DEFAULT_TARGET_LOGIN;
  if (!LOGIN.test(target)) throw new IdentityError('INVALID_TARGET');
  const cap = new Date((options.now ?? Date.now)()).toISOString();
  const to = toIso > cap ? cap : toIso;
  const windows: OfficialWindow[] = [];
  let authenticated = '';
  let accessMode: 'self' | 'other' = 'other';

  for (const [from, stop] of yearWindows(fromIso, to)) {
    const data = await client.graphql(QUERY, { login: target, from, to: stop }, Schema, {
      allowPartial: false,
    });
    if (data.user === null) throw new IdentityError('TARGET_NOT_FOUND');
    if (data.user.login.toLowerCase() !== target.toLowerCase())
      throw new IdentityError('TARGET_MISMATCH');
    authenticated = data.viewer.login;
    accessMode = authenticated.toLowerCase() === target.toLowerCase() ? 'self' : 'other';
    const c = data.user.contributionsCollection;
    windows.push({
      from,
      to: stop,
      commits: c.totalCommitContributions,
      pullRequests: c.totalPullRequestContributions,
      reviews: c.totalPullRequestReviewContributions,
      issues: c.totalIssueContributions,
      restricted: accessMode === 'self' ? c.restrictedContributionsCount : null,
      total: c.contributionCalendar.totalContributions,
      days: c.contributionCalendar.weeks.flatMap((w) =>
        w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
      ),
    });
  }
  return { target, authenticated, accessMode, windows };
}
