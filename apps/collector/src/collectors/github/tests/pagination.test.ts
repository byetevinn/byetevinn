import { describe, expect, it } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { createBudget, budgetedTransport } from '@byetevinn/github-client';
import { issuesCollector } from '../issues.js';
import { prCollectors } from '../prs.js';
import { fakeGithub, type FakeState } from '../../../../tests/helpers/fake-github.js';
import type { CollectRequest } from '../../types.js';

const who = { login: 'me', emails: [], excludedLogins: [] };
const retry = { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 };
const req = (over: Partial<CollectRequest> = {}): CollectRequest => ({
  sourceId: 'repo:1',
  window: { from: '2026-02-01T00:00:00Z', to: '2026-03-10T15:00:00Z' },
  cursor: null,
  budget: createBudget(1000),
  ...over,
});
const rev = (id: number, login = 'me') => ({
  databaseId: id,
  submittedAt: '2026-02-12T11:00:00Z',
  state: 'APPROVED',
  author: { login },
});
const ctx = { who, methodologyVersion: 'm1', nameOf: () => 'o/pub' };

describe('#13: review, reopen and timeline pagination', () => {
  const pr = (extra: object) => ({
    id: 'PR1',
    databaseId: 1,
    createdAt: '2026-02-10T10:00:00Z',
    updatedAt: '2026-02-12T10:00:00Z',
    mergedAt: null,
    closedAt: null,
    author: { login: 'other' },
    mergedBy: null,
    ...extra,
  });
  it('reads every review page and counts only reviews by me (no 100-review ceiling)', async () => {
    const all = Array.from({ length: 230 }, (_, i) => rev(1000 + i, i % 2 ? 'me' : 'someone'));
    const state: FakeState = {
      calls: [],
      repos: [
        {
          id: 1,
          full: 'o/pub',
          prs: [
            pr({
              reviews: {
                totalCount: 230,
                pageInfo: { hasNextPage: true, endCursor: 'c0' },
                nodes: all.slice(0, 100),
              },
              reviewsRest: all.slice(100),
            }),
          ],
        },
      ],
    };
    const [, reviews] = prCollectors(
      createGithubClient({ transport: fakeGithub(state), retry }),
      ctx,
    );
    const r = await reviews.collect(req());
    expect(r.events).toHaveLength(115);
    expect(r.gaps).toEqual([]);
    expect(state.calls.filter((c) => c === 'POST /graphql')).toHaveLength(3); // list + 2 follow-up pages
  });
  it('reports an explicit gap when the budget stops the pagination', async () => {
    const all = Array.from({ length: 230 }, (_, i) => rev(1000 + i));
    const state: FakeState = {
      calls: [],
      repos: [
        {
          id: 1,
          full: 'o/pub',
          prs: [
            pr({
              reviews: {
                totalCount: 230,
                pageInfo: { hasNextPage: true, endCursor: 'c0' },
                nodes: all.slice(0, 100),
              },
              reviewsRest: all.slice(100),
            }),
          ],
        },
      ],
    };
    const budget = createBudget({ rest: 0, graphql: 2 });
    const [, reviews] = prCollectors(
      createGithubClient({ transport: budgetedTransport(fakeGithub(state), budget), retry }),
      ctx,
    );
    const r = await reviews.collect(req({ budget }));
    expect(r.gaps.map((g) => g.reason)).toContain('reviews-truncated');
    expect(r.events.length).toBeLessThan(230);
  });
  it('ignores pending reviews, keeps dismissed ones, and records PR reopenings by me only', async () => {
    const state: FakeState = {
      calls: [],
      repos: [
        {
          id: 1,
          full: 'o/pub',
          prs: [
            pr({
              author: { login: 'me' },
              reviews: {
                totalCount: 0,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [],
              },
              timelineItems: {
                totalCount: 2,
                nodes: [
                  { id: 'R1', createdAt: '2026-02-11T10:00:00Z', actor: { login: 'me' } },
                  { id: 'R2', createdAt: '2026-02-12T09:00:00Z', actor: { login: 'maintainer' } },
                ],
              },
            }),
            pr({
              id: 'PR2',
              databaseId: 2,
              reviews: {
                totalCount: 2,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: [
                  { ...rev(1, 'me'), state: 'PENDING' },
                  { ...rev(2, 'me'), state: 'DISMISSED' },
                ],
              },
            }),
          ],
        },
      ],
    };
    const [prs, reviews] = prCollectors(
      createGithubClient({ transport: fakeGithub(state), retry }),
      ctx,
    );
    const p = await prs.collect(req());
    expect(p.events.filter((e) => e.kind === 'pr.reopened.by-me')).toHaveLength(1);
    const r = await reviews.collect(req());
    expect(r.events.map((e) => e.id)).toEqual(['review.submitted:repo:1:2']);
  });
  it('paginates issue timelines and flags a count that still does not add up', async () => {
    const items = Array.from({ length: 150 }, (_, i) => ({
      __typename: i % 2 ? 'ReopenedEvent' : 'ClosedEvent',
      id: `T${i}`,
      createdAt: '2026-02-12T10:00:00Z',
      actor: { login: 'me' },
    }));
    const issue = (extra: object) => ({
      id: 'I1',
      databaseId: 1,
      createdAt: '2026-02-10T10:00:00Z',
      updatedAt: '2026-02-12T10:00:00Z',
      author: { login: 'me' },
      ...extra,
    });
    const ok: FakeState = {
      calls: [],
      repos: [
        {
          id: 1,
          full: 'o/pub',
          issues: [
            issue({
              timelineItems: {
                totalCount: 150,
                pageInfo: { hasNextPage: true, endCursor: 'c0' },
                nodes: items.slice(0, 100),
              },
              timelineRest: items.slice(100),
            }),
          ],
        },
      ],
    };
    const r = await issuesCollector(
      createGithubClient({ transport: fakeGithub(ok), retry }),
      ctx,
    ).collect(req());
    expect(r.gaps).toEqual([]);
    expect(r.events.filter((e) => e.kind === 'issue.closed.by-me')).toHaveLength(75);
    const bad: FakeState = {
      calls: [],
      repos: [
        {
          id: 1,
          full: 'o/pub',
          issues: [
            issue({
              timelineItems: {
                totalCount: 150,
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: items.slice(0, 100),
              },
            }),
          ],
        },
      ],
    };
    const g = await issuesCollector(
      createGithubClient({ transport: fakeGithub(bad), retry }),
      ctx,
    ).collect(req());
    expect(g.gaps.map((x) => x.reason)).toEqual(['timeline-truncated']);
  });
});
