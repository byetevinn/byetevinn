import { describe, expect, it } from 'vitest';
import {
  mergeEvents,
  normalizeCommit,
  normalizeIssue,
  normalizePr,
  normalizeReview,
  type Identity,
  type PrNode,
} from '../../index.js';

const me: Identity = { login: 'me', emails: ['me@example.test'], excludedLogins: ['metrics-bot'] };
const T = (d: number): string => `2026-01-0${d}T10:00:00Z`;

const pr = (over: Partial<PrNode>): PrNode => ({
  databaseId: 1,
  createdAt: T(1),
  updatedAt: T(3),
  mergedAt: null,
  closedAt: null,
  author: { login: 'me' },
  mergedBy: null,
  ...over,
});

const kinds = (events: Array<{ kind: string }>): string[] => events.map((e) => e.kind);

describe('normalizePr: authorship vs action', () => {
  it('PR authored by me, merged by someone else', () => {
    const e = normalizePr(
      pr({ mergedAt: T(2), closedAt: T(2), mergedBy: { login: 'other' } }),
      's',
      me,
    );
    expect(kinds(e)).toEqual(['pr.created', 'pr.merged.authored']);
  });

  it('PR authored by me and merged by me counts both facts separately', () => {
    const e = normalizePr(
      pr({ mergedAt: T(2), closedAt: T(2), mergedBy: { login: 'ME' } }),
      's',
      me,
    );
    expect(kinds(e)).toEqual(['pr.created', 'pr.merged.authored', 'pr.merged.by-me']);
  });

  it("someone else's PR merged by me is only an action", () => {
    const e = normalizePr(
      pr({ author: { login: 'other' }, mergedAt: T(2), mergedBy: { login: 'me' } }),
      's',
      me,
    );
    expect(kinds(e)).toEqual(['pr.merged.by-me']);
  });

  it('closed without merge', () => {
    expect(kinds(normalizePr(pr({ closedAt: T(2) }), 's', me))).toEqual([
      'pr.created',
      'pr.closed-unmerged.authored',
    ]);
  });

  it('excludes own automations', () => {
    expect(normalizePr(pr({ author: { login: 'metrics-bot' } }), 's', me)).toEqual([]);
  });

  it('ignores PRs of others not merged by me', () => {
    expect(normalizePr(pr({ author: { login: 'other' } }), 's', me)).toEqual([]);
  });
});

describe('normalizeIssue', () => {
  const base = { databaseId: 9, createdAt: T(1), updatedAt: T(4), author: { login: 'me' } };

  it('separates authored issue closed by someone else from issue closed by me', () => {
    const own = normalizeIssue(
      {
        ...base,
        timeline: [{ type: 'closed', createdAt: T(2), actor: { login: 'other' }, id: 1 }],
      },
      's',
      me,
    );
    expect(kinds(own)).toEqual(['issue.created', 'issue.closed.authored']);

    const foreign = normalizeIssue(
      {
        ...base,
        author: { login: 'other' },
        timeline: [
          { type: 'closed', createdAt: T(2), actor: { login: 'me' }, id: 2 },
          { type: 'reopened', createdAt: T(3), actor: { login: 'me' }, id: 3 },
        ],
      },
      's',
      me,
    );
    expect(kinds(foreign)).toEqual(['issue.closed.by-me', 'issue.reopened.by-me']);
  });
});

describe('normalizeReview', () => {
  const r = (over = {}) => ({
    databaseId: 5,
    submittedAt: T(2),
    author: { login: 'me' },
    pullRequestAuthor: { login: 'other' },
    ...over,
  });
  it('counts submitted reviews on others PRs only', () => {
    expect(normalizeReview(r(), 's', me)).toHaveLength(1);
    expect(normalizeReview(r({ pullRequestAuthor: { login: 'me' } }), 's', me)).toEqual([]);
    expect(normalizeReview(r({ submittedAt: null }), 's', me)).toEqual([]);
  });
});

describe('normalizeCommit', () => {
  const c = (over = {}) => ({
    sha: 'a'.repeat(40),
    message: 'x',
    authoredAt: T(1),
    authorLogin: 'me',
    authorEmail: null,
    committerLogin: 'web-flow',
    ...over,
  });
  it('dedupes the same sha across sources through a global id', () => {
    const a = normalizeCommit(c(), 'src1', me);
    const b = normalizeCommit(c(), 'src2', me);
    expect(mergeEvents(a, b)).toHaveLength(1);
  });
  it('matches alias e-mail and co-author trailer; rejects mere committer', () => {
    expect(
      normalizeCommit(c({ authorLogin: null, authorEmail: 'ME@example.test' }), 's', me),
    ).toHaveLength(1);
    const co = c({ authorLogin: 'other', message: 'x\n\nCo-authored-by: Me <me@example.test>' });
    expect(normalizeCommit(co, 's', me)).toHaveLength(1);
    expect(normalizeCommit(c({ authorLogin: 'other', committerLogin: 'me' }), 's', me)).toEqual([]);
  });
  it('excludes automations', () => {
    expect(normalizeCommit(c({ authorLogin: 'metrics-bot' }), 's', me)).toEqual([]);
  });
});

describe('mergeEvents', () => {
  it('is idempotent and keeps the newest version', () => {
    const [old] = normalizePr(pr({}), 's', me);
    const [fresh] = normalizePr(pr({ updatedAt: T(5) }), 's', me);
    const once = mergeEvents([old!], [fresh!]);
    expect(once[0]?.updatedAt).toBe(T(5));
    expect(mergeEvents(once, [old!, fresh!])).toEqual(once);
  });
});

describe('merge cohort fields', () => {
  it('puts mergedAt on pr.created and the cycle on the merge event', () => {
    const who = { login: 'me', emails: [], excludedLogins: [] };
    const node = {
      databaseId: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-03T00:00:00Z',
      mergedAt: '2026-01-02T00:00:00Z',
      closedAt: '2026-01-02T00:00:00Z',
      author: { login: 'me' },
      mergedBy: { login: 'other' },
    };
    const events = normalizePr(node, 's1', who);
    expect(events.find((e) => e.kind === 'pr.created')?.mergedAt).toBe('2026-01-02T00:00:00Z');
    expect(events.find((e) => e.kind === 'pr.merged.authored')?.cycleSeconds).toBe(86400);
    const open = normalizePr(
      { ...node, mergedAt: null, closedAt: null, mergedBy: null },
      's1',
      who,
    );
    expect(open.find((e) => e.kind === 'pr.created')?.mergedAt).toBeUndefined();
  });
});
