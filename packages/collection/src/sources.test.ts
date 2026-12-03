import { describe, expect, it } from 'vitest';
import { createGithubClient, type Transport } from '@byetevinn/github-client';
import {
  decideSource,
  discoverSources,
  diffSources,
  fetchOfficialContributions,
  yearWindows,
  type Allowlist,
  type Source,
} from './index.js';

const src = (id: number, over: Partial<Source> = {}): Source => ({
  key: `repo:${id}`,
  ownerKind: 'personal',
  fork: false,
  archived: false,
  disabled: false,
  ...over,
});
const allow = (collect: number[], disclose: number[] = [], includeForks = false): Allowlist => ({
  collect: new Set(collect.map((i) => `repo:${i}`)),
  disclose: new Set(disclose.map((i) => `repo:${i}`)),
  includeForks,
});

describe('decideSource', () => {
  it('requires the allowlist and separates collection from disclosure', () => {
    expect(decideSource(src(1), allow([]))).toMatchObject({
      collect: false,
      reason: 'not-allowlisted',
    });
    expect(decideSource(src(1), allow([1]))).toMatchObject({ collect: true, publish: false });
    expect(decideSource(src(1), allow([1], [1]))).toMatchObject({ collect: true, publish: true });
  });
  it('applies fork, disabled and archived policy', () => {
    expect(decideSource(src(1, { fork: true }), allow([1]))).toMatchObject({
      collect: false,
      reason: 'fork',
    });
    expect(decideSource(src(1, { fork: true }), allow([1], [], true))).toMatchObject({
      collect: true,
    });
    expect(decideSource(src(1, { disabled: true }), allow([1]))).toMatchObject({
      reason: 'disabled',
    });
    expect(decideSource(src(1, { archived: true }), allow([1]))).toMatchObject({
      reason: 'archived-frozen',
    });
  });
});

describe('diffSources', () => {
  it('flags new access for review and revoked access, without widening scope', () => {
    const report = diffSources([src(1), src(2)], allow([1, 3]));
    expect(report).toEqual({ pendingReview: ['repo:2'], revoked: ['repo:3'] });
  });
});

describe('discoverSources', () => {
  it('paginates and dedupes, classifying owner kind', async () => {
    const repo = (id: number, type: string) => ({
      id,
      fork: false,
      archived: false,
      owner: { type },
    });
    const pages = [
      Array.from({ length: 100 }, (_, i) => repo(i, 'User')),
      [repo(5, 'User'), repo(900, 'Organization')],
    ];
    const transport: Transport = async (req) => ({
      status: 200,
      headers: {},
      data: pages[(req.params?.['page'] as number) - 1] ?? [],
    });
    const found = await discoverSources(createGithubClient({ transport }));
    expect(found).toHaveLength(101);
    expect(found.find((s) => s.key === 'repo:900')?.ownerKind).toBe('organization');
  });
});

describe('official contributions', () => {
  it('splits spans into windows of at most one year', () => {
    const w = yearWindows('2023-06-01T00:00:00Z', '2025-03-01T00:00:00Z');
    expect(w).toHaveLength(2);
    expect(w[0]?.[0]).toBe('2023-06-01T00:00:00.000Z');
    expect(w[1]?.[1]).toBe('2025-03-01T00:00:00.000Z');
  });

  it('keeps official counts separate and the restricted count anonymous', async () => {
    const collection = {
      totalCommitContributions: 3,
      totalPullRequestContributions: 2,
      totalPullRequestReviewContributions: 1,
      totalIssueContributions: 0,
      restrictedContributionsCount: 7,
      contributionCalendar: {
        totalContributions: 13,
        weeks: [{ contributionDays: [{ date: '2026-01-01', contributionCount: 4 }] }],
      },
    };
    const transport: Transport = async () => ({
      status: 200,
      headers: {},
      data: { data: { viewer: { contributionsCollection: collection }, rateLimit: { cost: 1 } } },
    });
    const client = createGithubClient({ transport });
    const [w] = await fetchOfficialContributions(
      client,
      '2026-01-01T00:00:00Z',
      '2026-06-01T00:00:00Z',
    );
    expect(w).toMatchObject({
      commits: 3,
      pullRequests: 2,
      reviews: 1,
      issues: 0,
      restricted: 7,
      total: 13,
    });
    expect(w?.days).toEqual([{ date: '2026-01-01', count: 4 }]);
    expect(client.telemetry().graphqlCost).toBe(1);
  });
});
