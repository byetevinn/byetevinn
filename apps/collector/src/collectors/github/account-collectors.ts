import {
  eventId,
  isMe,
  normalizeReview,
  type Identity,
  type NormalizedEvent,
} from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, Collector, Gap } from '../types.js';
import { splitName } from './common.js';
import { classifyAccountSource } from './account-classify.js';
import {
  CommitSearchSchema,
  cycleSec,
  IssueSearchSchema,
  repoFullNameFromApiUrl,
  ReviewsListSchema,
  stepSearchWindow,
  toUtcIso,
  unpackSearchCursor,
  type SearchSlice,
} from './account-search.js';

export interface AccountCollectorOptions {
  login: string;
  who: Identity;
  /** Full names (`owner/repo`) already collected & disclosed by `repo-owned` (skipped here to avoid duplicate IDs/overwriting stats). */
  ownDisclosedRepoFullNames?: ReadonlySet<string>;
  /** Explicitly authorized organization logins (lowercase). */
  authorizedOrgLogins?: ReadonlySet<string>;
}

/** Account-first commit counter via `/search/commits`; preserves `known` commits (e.g. own-repo commits with line stats). */
export function accountCommitsCollector(
  client: GithubClient,
  opts: AccountCollectorOptions,
): Collector {
  return {
    name: 'account-commits',
    kind: 'commits',
    kinds: ['commit.authored'],
    async collect(req: CollectRequest) {
      const stack = unpackSearchCursor(req.cursor, [
        { kind: 'commits', from: req.window.from, to: req.window.to, page: 1 },
      ]);
      return stepSearchWindow({
        client,
        url: '/search/commits',
        buildQuery: (s) => `author:${opts.login} author-date:${s.from}..${s.to}`,
        stack,
        schema: CommitSearchSchema,
        budget: req.budget,
        signal: req.signal,
        onItems: async (_slice, items) => {
          const refs = items.map((item) => ({
            id: eventId('commit.authored', 'global', item.sha),
            occurredAt: toUtcIso(item.commit.author.date),
          }));
          const existing = req.known ? await req.known(refs) : new Map<string, NormalizedEvent>();
          const events: NormalizedEvent[] = [];
          for (const item of items) {
            const id = eventId('commit.authored', 'global', item.sha);
            if (existing.has(id)) continue;
            const dt = toUtcIso(item.commit.author.date);
            events.push({
              id,
              kind: 'commit.authored',
              occurredAt: dt,
              sourceId: req.sourceId,
              sourceClass: classifyAccountSource(item.repository?.full_name, opts),
              updatedAt: dt,
            });
          }
          return { events, gaps: [] };
        },
      });
    },
  };
}

/** Account-first PR collector across created, merged-authored, and closed-unmerged windows. */
export function accountPrsCollector(
  client: GithubClient,
  opts: AccountCollectorOptions,
): Collector {
  const queries: Record<string, (s: SearchSlice) => string> = {
    created: (s) => `is:pr author:${opts.login} created:${s.from}..${s.to}`,
    merged: (s) => `is:pr is:merged author:${opts.login} merged:${s.from}..${s.to}`,
    'closed-unmerged': (s) =>
      `is:pr is:closed -is:merged author:${opts.login} closed:${s.from}..${s.to}`,
  };
  return {
    name: 'account-prs',
    kind: 'prs',
    kinds: ['pr.created', 'pr.merged.authored', 'pr.closed-unmerged.authored'],
    async collect(req: CollectRequest) {
      const initial: SearchSlice[] = ['closed-unmerged', 'merged', 'created'].map((kind) => ({
        kind,
        from: req.window.from,
        to: req.window.to,
        page: 1,
      }));
      const stack = unpackSearchCursor(req.cursor, initial);
      return stepSearchWindow({
        client,
        url: '/search/issues',
        buildQuery: (s) => queries[s.kind]!(s),
        stack,
        schema: IssueSearchSchema,
        budget: req.budget,
        signal: req.signal,
        onItems: (slice, items) => {
          const events: NormalizedEvent[] = [];
          for (const item of items) {
            const full = repoFullNameFromApiUrl(item.repository_url);
            if (full && opts.ownDisclosedRepoFullNames?.has(full)) continue;
            const sourceClass = classifyAccountSource(full, opts);
            const mergedAt = item.pull_request?.merged_at ?? null;
            if (slice.kind === 'created') {
              events.push({
                id: eventId('pr.created', req.sourceId, item.id),
                kind: 'pr.created',
                occurredAt: item.created_at,
                sourceId: req.sourceId,
                sourceClass,
                updatedAt: item.updated_at,
                ...(mergedAt ? { mergedAt } : {}),
              });
            } else if (slice.kind === 'merged' && mergedAt) {
              events.push({
                id: eventId('pr.merged.authored', req.sourceId, item.id),
                kind: 'pr.merged.authored',
                occurredAt: mergedAt,
                sourceId: req.sourceId,
                sourceClass,
                updatedAt: item.updated_at,
                cycleSeconds: cycleSec(item.created_at, mergedAt),
              });
            } else if (slice.kind === 'closed-unmerged' && item.closed_at && !mergedAt) {
              events.push({
                id: eventId('pr.closed-unmerged.authored', req.sourceId, item.id),
                kind: 'pr.closed-unmerged.authored',
                occurredAt: item.closed_at,
                sourceId: req.sourceId,
                sourceClass,
                updatedAt: item.updated_at,
              });
            }
          }
          return { events, gaps: [] };
        },
      });
    },
  };
}

/** Account-first issue collector across created and closed-authored windows. */
export function accountIssuesCollector(
  client: GithubClient,
  opts: AccountCollectorOptions,
): Collector {
  const queries: Record<string, (s: SearchSlice) => string> = {
    created: (s) => `is:issue author:${opts.login} created:${s.from}..${s.to}`,
    closed: (s) => `is:issue is:closed author:${opts.login} closed:${s.from}..${s.to}`,
  };
  return {
    name: 'account-issues',
    kind: 'issues',
    kinds: ['issue.created', 'issue.closed.authored'],
    async collect(req: CollectRequest) {
      const initial: SearchSlice[] = ['closed', 'created'].map((kind) => ({
        kind,
        from: req.window.from,
        to: req.window.to,
        page: 1,
      }));
      const stack = unpackSearchCursor(req.cursor, initial);
      return stepSearchWindow({
        client,
        url: '/search/issues',
        buildQuery: (s) => queries[s.kind]!(s),
        stack,
        schema: IssueSearchSchema,
        budget: req.budget,
        signal: req.signal,
        onItems: (slice, items) => {
          const events: NormalizedEvent[] = [];
          for (const item of items) {
            const full = repoFullNameFromApiUrl(item.repository_url);
            if (full && opts.ownDisclosedRepoFullNames?.has(full)) continue;
            const sourceClass = classifyAccountSource(full, opts);
            if (slice.kind === 'created') {
              events.push({
                id: eventId('issue.created', req.sourceId, item.id),
                kind: 'issue.created',
                occurredAt: item.created_at,
                sourceId: req.sourceId,
                sourceClass,
                updatedAt: item.updated_at,
              });
            } else if (slice.kind === 'closed' && item.closed_at) {
              events.push({
                id: eventId('issue.closed.authored', req.sourceId, item.id),
                kind: 'issue.closed.authored',
                occurredAt: item.closed_at,
                sourceId: req.sourceId,
                sourceClass,
                updatedAt: item.updated_at,
                cycleSeconds: cycleSec(item.created_at, item.closed_at),
              });
            }
          }
          return { events, gaps: [] };
        },
      });
    },
  };
}

/** Account-first review collector: discovers PRs via `reviewed-by` and fetches actual submitted reviews. */
export function accountReviewsCollector(
  client: GithubClient,
  opts: AccountCollectorOptions,
): Collector {
  return {
    name: 'account-reviews',
    kind: 'reviews',
    kinds: ['review.submitted'],
    async collect(req: CollectRequest) {
      const stack = unpackSearchCursor(req.cursor, [
        { kind: 'reviews', from: req.window.from, to: req.window.to, page: 1 },
      ]);
      return stepSearchWindow({
        client,
        url: '/search/issues',
        buildQuery: (s) =>
          `is:pr reviewed-by:${opts.login} -author:${opts.login} updated:${s.from}..${s.to}`,
        stack,
        schema: IssueSearchSchema,
        budget: req.budget,
        signal: req.signal,
        onItems: async (_slice, items) => {
          const events: NormalizedEvent[] = [];
          const gaps: Gap[] = [];
          for (const item of items) {
            const full = repoFullNameFromApiUrl(item.repository_url);
            if (full && opts.ownDisclosedRepoFullNames?.has(full)) continue;
            const sourceClass = classifyAccountSource(full, opts);
            const parts = splitName(full);
            if (!parts || req.budget.remaining() <= 0) continue;
            try {
              const res = await client.rest(
                `/repos/${parts[0]}/${parts[1]}/pulls/${item.number}/reviews`,
                { per_page: 100 },
                ReviewsListSchema,
                { signal: req.signal },
              );
              for (const r of res.data) {
                if (!r.submitted_at || r.state === 'PENDING' || !isMe(opts.who, r.user?.login))
                  continue;
                if (r.submitted_at < req.window.from || r.submitted_at > req.window.to) continue;
                events.push(
                  ...normalizeReview(
                    {
                      databaseId: r.id,
                      submittedAt: r.submitted_at,
                      state: r.state,
                      author: r.user,
                      pullRequestAuthor: item.user,
                    },
                    req.sourceId,
                    opts.who,
                  ).map((ev) => ({ ...ev, sourceClass })),
                );
              }
            } catch (e) {
              if (e instanceof GithubError && (e.status === 403 || e.status === 404)) {
                gaps.push({
                  from: req.window.from,
                  to: req.window.to,
                  reason: 'review-access-restricted',
                });
                continue;
              }
              throw e;
            }
          }
          return { events, gaps };
        },
      });
    },
  };
}
