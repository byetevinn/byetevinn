import { z } from 'zod';
import type { GithubClient } from '@byetevinn/github-client';

const QUERY = `query($from: DateTime!, $to: DateTime!) {
  viewer { contributionsCollection(from: $from, to: $to) {
    totalCommitContributions totalPullRequestContributions
    totalPullRequestReviewContributions totalIssueContributions
    restrictedContributionsCount
    contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
  } }
  rateLimit { cost }
}`;

const Schema = z.object({
  viewer: z.object({
    contributionsCollection: z.object({
      totalCommitContributions: z.number(),
      totalPullRequestContributions: z.number(),
      totalPullRequestReviewContributions: z.number(),
      totalIssueContributions: z.number(),
      restrictedContributionsCount: z.number(),
      contributionCalendar: z.object({
        totalContributions: z.number(),
        weeks: z.array(
          z.object({
            contributionDays: z.array(
              z.object({ date: z.string(), contributionCount: z.number() }),
            ),
          }),
        ),
      }),
    }),
  }),
});

export interface OfficialWindow {
  from: string;
  to: string;
  commits: number;
  pullRequests: number;
  reviews: number;
  issues: number;
  /** Anonymous count from restricted sources: a number only, no private detail. */
  restricted: number;
  total: number;
  days: Array<{ date: string; count: number }>;
}

/** GraphQL accepts at most a 1-year span per query. */
export function yearWindows(fromIso: string, toIso: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  let start = Date.parse(fromIso);
  const end = Date.parse(toIso);
  while (start < end) {
    const next = new Date(start);
    next.setUTCFullYear(next.getUTCFullYear() + 1);
    const stop = Math.min(next.getTime() - 1000, end);
    out.push([new Date(start).toISOString(), new Date(stop).toISOString()]);
    start = stop + 1000;
  }
  return out;
}

export async function fetchOfficialContributions(
  client: GithubClient,
  fromIso: string,
  toIso: string,
): Promise<OfficialWindow[]> {
  const windows: OfficialWindow[] = [];
  for (const [from, to] of yearWindows(fromIso, toIso)) {
    const data = await client.graphql(
      QUERY,
      { from, to },
      Schema.extend({ rateLimit: z.object({ cost: z.number() }).optional() }),
    );
    const c = data.viewer.contributionsCollection;
    windows.push({
      from,
      to,
      commits: c.totalCommitContributions,
      pullRequests: c.totalPullRequestContributions,
      reviews: c.totalPullRequestReviewContributions,
      issues: c.totalIssueContributions,
      restricted: c.restrictedContributionsCount,
      total: c.contributionCalendar.totalContributions,
      days: c.contributionCalendar.weeks.flatMap((w) =>
        w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })),
      ),
    });
  }
  return windows;
}
