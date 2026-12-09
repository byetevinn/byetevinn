import { describe, expect, it } from 'vitest';
import { createGithubClient } from '@byetevinn/github-client';
import { codeStats, CODE_FILTER_REVISION, CODE_FILTER_VERSION, isExcluded } from '../filters.js';
import { commitsCollector } from '../commits.js';
import { issuesCollector } from '../issues.js';
import { officialCollector } from '../official.js';
import { prCollectors } from '../prs.js';
import { repositoryLanguages } from '../languages.js';
import { createBudget, type CollectRequest, type Collector } from '../../types.js';
import {
  commit,
  detail,
  fakeGithub,
  type FakeState,
} from '../../../../tests/helpers/fake-github.js';

const who = { login: 'me', emails: ['me@example.test'], excludedLogins: ['metrics-bot'] };
const state = (over: Partial<FakeState> = {}): FakeState => ({
  repos: [{ id: 1, full: 'o/pub' }],
  calls: [],
  ...over,
});
const mk = (s: FakeState) =>
  createGithubClient({
    transport: fakeGithub(s),
    retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
  });
const ctx = (s: FakeState) => ({
  methodologyVersion: 'm1',
  who,
  nameOf: (id: string) => s.repos.find((r) => `repo:${r.id}` === id)?.full,
});
const req = (over: Partial<CollectRequest> = {}): CollectRequest => ({
  sourceId: 'repo:1',
  window: { from: '2026-02-01T00:00:00Z', to: '2026-03-10T15:00:00Z' },
  cursor: null,
  budget: createBudget(1000),
  ...over,
});
const run = (c: Collector, over?: Partial<CollectRequest>) => c.collect(req(over));

describe('code filters', () => {
  it('excludes generated files, keeps hand-written migrations, include wins over exclude', () => {
    for (const f of [
      'pnpm-lock.yaml',
      'apps/web/package-lock.json',
      'drizzle/meta/_journal.json',
      'drizzle/meta/0001_snapshot.json',
      'src/__snapshots__/a.snap',
      'dist/index.js',
      'public/app.min.js',
      'vendor/x/y.go',
      'api/gen.pb.go',
    ])
      expect(isExcluded(f).excluded, f).toBe(true);
    for (const f of [
      'drizzle/0001_add_users.sql',
      'db/migrations/0002_hand.sql',
      'migrations/20261208_init.sql',
      '20261208_create_schema.sql',
    ])
      expect(isExcluded(f).excluded, f).toBe(true);
    for (const f of ['src/index.ts', 'README.md']) expect(isExcluded(f).excluded, f).toBe(false);
    expect(isExcluded('drizzle/0001_add_users.sql')).toEqual({
      excluded: true,
      rule: 'migrations-db',
    });
    expect(isExcluded('db/backup-dump.sql')).toEqual({
      excluded: true,
      rule: 'sql-dumps',
    });
    expect(isExcluded('var/prod.dump.gz')).toEqual({
      excluded: true,
      rule: 'sql-dumps',
    });
  });
  it('sums raw and adjusted separately with a version and never adds binary files', () => {
    const s = codeStats([
      { filename: 'src/a.ts', additions: 10, deletions: 2 },
      { filename: 'pnpm-lock.yaml', additions: 500, deletions: 400 },
      { filename: 'logo.png', additions: 0, deletions: 0 },
    ]);
    expect(s).toEqual({
      rawAdded: 510,
      rawRemoved: 402,
      adjAdded: 10,
      adjRemoved: 2,
      filterVersion: CODE_FILTER_VERSION,
      filterRevision: CODE_FILTER_REVISION,
      languages: { TypeScript: 12 },
      unclassifiedLines: 0,
    });
  });
});

describe('commits collector', () => {
  const repo = () => ({
    id: 1,
    full: 'o/pub',
    commits: [
      commit('a1'),
      commit('a2', { login: null, email: 'ME@example.test' }), // authorized alias
      commit('a3', {
        login: 'other',
        email: 'x@example.test',
        message: 'x\n\nCo-authored-by: Me <me@example.test>',
      }),
      commit('a4', { login: 'other', email: 'x@example.test' }), // not mine
      commit('a5', { parents: 2 }), // merge commit: not counted
      commit('a6', { committer: 'metrics-bot' }), // own automation excluded
    ],
    details: {
      a1: detail([
        ['src/a.ts', 10, 2],
        ['pnpm-lock.yaml', 500, 400],
        ['drizzle/0001_x.sql', 4, 0],
      ]),
      a2: detail([['src/b.ts', 1, 1]]),
      a3: detail([['src/c.ts', 3, 0]]),
    },
  });
  it('attributes by author/alias/co-author, skips merges and automation, filters diffs', async () => {
    const s = state({ repos: [repo()] });
    const r = await run(commitsCollector(mk(s), ctx(s)));
    expect(r.events.map((e) => e.id).sort()).toEqual([
      'commit.authored:global:a1',
      'commit.authored:global:a2',
      'commit.authored:global:a3',
    ]);
    const a1 = r.events.find((e) => e.id.endsWith('a1'))!;
    expect(a1.code).toMatchObject({
      rawAdded: 514,
      rawRemoved: 402,
      adjAdded: 10,
      adjRemoved: 2,
      filterVersion: 'cf2',
    });
    expect(r.gaps).toEqual([]);
    expect(JSON.stringify(r)).not.toContain('ghp_');
  });
});

const prNode = (id: number, o: object = {}) => ({
  databaseId: id,
  createdAt: '2026-02-10T10:00:00Z',
  updatedAt: '2026-02-12T10:00:00Z',
  mergedAt: null,
  closedAt: null,
  author: { login: 'me' },
  mergedBy: null,
  reviews: { totalCount: 0, nodes: [] },
  ...o,
});

describe('PR and review collectors', () => {
  it('separates authorship from action and shares one fetch', async () => {
    const prs = [
      prNode(1, {
        mergedAt: '2026-02-11T10:00:00Z',
        closedAt: '2026-02-11T10:00:00Z',
        mergedBy: { login: 'maintainer' },
      }), // mine, merged by someone else
      prNode(2, {
        author: { login: 'contributor' },
        mergedAt: '2026-02-12T10:00:00Z',
        mergedBy: { login: 'me' },
      }), // theirs, merged by me
      prNode(3, { closedAt: '2026-02-13T10:00:00Z' }), // mine, closed unmerged
      prNode(4, { author: { login: 'metrics-bot' } }), // automation
      prNode(5, {
        author: { login: 'contributor' },
        reviews: {
          totalCount: 3,
          nodes: [
            { databaseId: 50, submittedAt: '2026-02-12T11:00:00Z', author: { login: 'me' } },
            { databaseId: 51, submittedAt: null, author: { login: 'me' } },
          ],
        },
      }),
      prNode(6, {
        reviews: {
          totalCount: 1,
          nodes: [{ databaseId: 60, submittedAt: '2026-02-12T11:00:00Z', author: { login: 'me' } }],
        },
      }), // review on my own PR: not counted
      prNode(7, { updatedAt: '2025-01-01T00:00:00Z' }), // older than the window: stops the page
    ];
    const s = state({ repos: [{ id: 1, full: 'o/pub', prs }] });
    const [prC, revC] = prCollectors(mk(s), ctx(s));
    const a = await run(prC);
    const b = await run(revC);
    const kinds = (r: typeof a) =>
      r.events.map((e) => `${e.kind}:${e.id.split(':').at(-1)}`).sort();
    expect(kinds(a)).toEqual([
      'pr.closed-unmerged.authored:3',
      'pr.created:1',
      'pr.created:3',
      'pr.created:6',
      'pr.merged.authored:1',
      'pr.merged.by-me:2',
    ]);
    expect(a.events.find((e) => e.kind === 'pr.created' && e.id.endsWith(':1'))?.mergedAt).toBe(
      '2026-02-11T10:00:00Z',
    );
    expect(kinds(b)).toEqual(['review.submitted:50']);
    expect(b.gaps.map((g) => g.reason)).toContain('reviews-truncated');
    expect(a.gaps).toEqual([]);
    expect(s.calls.filter((c) => c === 'POST /graphql')).toHaveLength(1);
  });

  it('ignores unfiltered timelineItems.totalCount when pageInfo.hasNextPage is false, and flags real truncation', async () => {
    const prs = [
      prNode(10, {
        timelineItems: {
          totalCount: 9,
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [],
        },
      }),
      prNode(11, {
        timelineItems: {
          totalCount: 120,
          pageInfo: { hasNextPage: true, endCursor: 'c1' },
          nodes: [],
        },
      }),
    ];
    const s = state({ repos: [{ id: 1, full: 'o/pub', prs }] });
    const [prC] = prCollectors(mk(s), ctx(s));
    const res = await run(prC);
    expect(res.gaps).toHaveLength(1);
    expect(res.gaps[0]?.reason).toBe('prs-truncated');
  });
});

describe('issues collector', () => {
  it('uses timeline actors; closedAt and authorship are not enough', async () => {
    const t = (n: string, type: string, actor: string) => ({
      __typename: type,
      id: n,
      createdAt: '2026-02-12T10:00:00Z',
      actor: { login: actor },
    });
    const issues = [
      {
        databaseId: 1,
        createdAt: '2026-02-10T10:00:00Z',
        updatedAt: '2026-02-12T10:00:00Z',
        author: { login: 'me' },
        timelineItems: {
          totalCount: 3,
          nodes: [
            t('c1', 'ClosedEvent', 'someone'),
            t('r1', 'ReopenedEvent', 'me'),
            t('c2', 'ClosedEvent', 'me'),
          ],
        },
      },
      {
        databaseId: 2,
        createdAt: '2026-02-10T10:00:00Z',
        updatedAt: '2026-02-12T10:00:00Z',
        author: { login: 'other' },
        timelineItems: { totalCount: 1, nodes: [t('c3', 'ClosedEvent', 'me')] },
      },
      {
        databaseId: 3,
        createdAt: '2026-02-10T10:00:00Z',
        updatedAt: '2026-02-12T10:00:00Z',
        author: { login: 'me' },
        timelineItems: { totalCount: 150, nodes: [] },
      },
    ];
    const s = state({ repos: [{ id: 1, full: 'o/pub', issues }] });
    const r = await run(issuesCollector(mk(s), ctx(s)));
    const kinds = r.events.map((e) => e.kind).sort();
    expect(kinds.filter((k) => k === 'issue.created')).toHaveLength(2);
    expect(kinds.filter((k) => k === 'issue.closed.authored')).toHaveLength(2); // two closings of my issue, by anyone
    expect(kinds.filter((k) => k === 'issue.closed.by-me')).toHaveLength(2); // c2 (mine) and c3 (theirs)
    expect(kinds.filter((k) => k === 'issue.reopened.by-me')).toHaveLength(1);
    expect(r.gaps.map((g) => g.reason)).toContain('timeline-truncated');
  });
});

describe('official and languages', () => {
  it('emits one event per active day keeping the calendar date', async () => {
    const s = state({
      official: [
        { date: '2026-02-03', contributionCount: 4 },
        { date: '2026-02-04', contributionCount: 0 },
        { date: '2025-12-31', contributionCount: 9 },
      ],
    });
    const r = await run(officialCollector(mk(s), 'me'), { sourceId: 'official:me' });
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({
      kind: 'contribution.official',
      day: '2026-02-03',
      count: 4,
    });
  });
  it('publishes only allowlisted languages with honest shares and flags partial coverage', async () => {
    const s = state({
      repos: [
        { id: 1, full: 'o/pub', languages: { TypeScript: 600, SecretDSL: 300, Python: 100 } },
      ],
    });
    const ok = await repositoryLanguages(mk(s), ctx(s), ['repo:1'], '2026-03-10');
    expect(ok.items).toEqual([
      { basis: 'repository-bytes', language: 'TypeScript', percent: 60 },
      { basis: 'repository-bytes', language: 'Python', percent: 10 },
    ]);
    expect(ok.coverage.status).toBe('complete');
    const bad = await repositoryLanguages(
      mk({ ...s, failLanguages: true }),
      ctx(s),
      ['repo:1', 'repo:2'],
      '2026-03-10',
    );
    expect(bad.coverage.status).toBe('partial');
    expect((await repositoryLanguages(mk(s), ctx(s), [], '2026-03-10')).coverage.status).toBe(
      'unavailable',
    );
  });
});
