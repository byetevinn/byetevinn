import { eventId, isMe, normalizeReview, type NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { CollectRequest, Collector, Gap } from '../types.js';
import { splitName } from './common.js';
import { enrichCode } from './account-code.js';
import {
  classifyAccountSourceAsync,
  sourceRefFor,
  type AccountCollectorOptions,
} from './account-classify.js';
export type { AccountCollectorOptions };
import {
  CommitSearchSchema,
  cycleSec,
  IssueSearchSchema,
  repoFullNameFromApiUrl,
  ReviewsListSchema,
  stepSearchWindow,
  toPrAccountEvent,
  toUtcIso,
  unpackSearchCursor,
  type SearchSlice,
} from './account-search.js';

/** Account-first commit counter via `/search/commits`; preserves `known` commits (e.g. own-repo commits with line stats). */
export function accountCommitsCollector(
  client: GithubClient,
  opts: AccountCollectorOptions,
): Collector {
  const counter = opts.enrichCodeStats?.counter ?? { count: 0 };
  return {
    name: 'account-commits',
    kind: 'commits',
    kinds: ['commit.authored'],
    authoritativeDelete: false,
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
          const observedIds: string[] = [];
          for (const item of items) {
            const id = eventId('commit.authored', 'global', item.sha);
            const prev = existing.get(id);
            if (prev && prev.sourceId.startsWith('repo:')) {
              observedIds.push(id);
              continue;
            }
            const dt = toUtcIso(item.commit.author.date);
            const sourceClass = await classifyAccountSourceAsync(
              item.repository?.full_name,
              opts,
              item.repository?.private,
            );
            const sourceRef = sourceRefFor(sourceClass, item.repository?.full_name, opts.login);
            const code = await enrichCode(client, item, sourceClass, prev, opts, req, counter);
            const same = prev?.sourceClass === sourceClass && prev.sourceRef === sourceRef;
            const codeUpToDate = prev?.code !== undefined && prev.code === code;
            if (same && (codeUpToDate || !code)) {
              observedIds.push(id);
              continue;
            }
            events.push({
              id,
              kind: 'commit.authored',
              occurredAt: dt,
              sourceId: req.sourceId,
              sourceClass,
              ...(sourceRef && { sourceRef }),
              ...(code && { code }),
              updatedAt: dt,
            });
          }
          return { events, observedIds, gaps: [] };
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
    authoritativeDelete: false,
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
        onItems: async (slice, items) => {
          const events: NormalizedEvent[] = [];
          for (const item of items) {
            const full = repoFullNameFromApiUrl(item.repository_url);
            if (!opts.includeOwnDisclosed && full && opts.ownDisclosedRepoFullNames?.has(full))
              continue;
            const sourceClass = await classifyAccountSourceAsync(full, opts);
            const sourceRef = sourceRefFor(sourceClass, full, opts.login);
            const ev = toPrAccountEvent(
              slice.kind,
              req.sourceId,
              item,
              sourceClass,
              sourceRef,
              eventId,
            );
            if (ev) events.push(ev);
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
    authoritativeDelete: false,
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
        onItems: async (slice, items) => {
          const events: NormalizedEvent[] = [];
          for (const item of items) {
            const full = repoFullNameFromApiUrl(item.repository_url);
            if (!opts.includeOwnDisclosed && full && opts.ownDisclosedRepoFullNames?.has(full))
              continue;
            const sourceClass = await classifyAccountSourceAsync(full, opts);
            const sourceRef = sourceRefFor(sourceClass, full, opts.login);
            if (slice.kind === 'created') {
              events.push({
                id: eventId('issue.created', req.sourceId, item.id),
                kind: 'issue.created',
                occurredAt: item.created_at,
                sourceId: req.sourceId,
                sourceClass,
                ...(sourceRef && { sourceRef }),
                updatedAt: item.updated_at,
              });
            } else if (slice.kind === 'closed' && item.closed_at) {
              events.push({
                id: eventId('issue.closed.authored', req.sourceId, item.id),
                kind: 'issue.closed.authored',
                occurredAt: item.closed_at,
                sourceId: req.sourceId,
                sourceClass,
                ...(sourceRef && { sourceRef }),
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
    authoritativeDelete: false,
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
            if (!opts.includeOwnDisclosed && full && opts.ownDisclosedRepoFullNames?.has(full))
              continue;
            const sourceClass = await classifyAccountSourceAsync(full, opts);
            const sourceRef = sourceRefFor(sourceClass, full, opts.login);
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
                  ).map((ev) => ({ ...ev, sourceClass, ...(sourceRef && { sourceRef }) })),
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
