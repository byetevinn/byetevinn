import { describe, expect, it } from 'vitest';
import {
  budgetedTransport,
  createBudget,
  createGithubClient,
  type Transport,
} from '@byetevinn/github-client';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { PrivacyError, publishDataset } from '@byetevinn/privacy';
import { classifyAccountSource, isAccountSourceClassEligible } from '../account-classify.js';
import {
  accountCommitsCollector,
  accountIssuesCollector,
  accountPrsCollector,
  accountReviewsCollector,
} from '../account-collectors.js';

const WHO = { login: 'me', emails: ['me@example.com'], excludedLogins: [] };
const ok = (data: unknown) => ({ status: 200, headers: {}, data });

describe('incremental account source classification (fail-closed)', () => {
  it('classifies own-personal, org-authorized, third-party and unknown without storing names', () => {
    const ctx = {
      login: 'me',
      ownDisclosedRepoFullNames: new Set(['alias/own-repo']),
      authorizedOrgLogins: new Set(['acme-org']),
    };
    expect(classifyAccountSource('me/personal', ctx)).toBe('own-personal');
    expect(classifyAccountSource('Me/Case', ctx)).toBe('own-personal');
    expect(classifyAccountSource('alias/own-repo', ctx)).toBe('own-personal');
    expect(classifyAccountSource('Acme-Org/service', ctx)).toBe('org-authorized');
    expect(classifyAccountSource('other-org/repo', ctx)).toBe('third-party');
    expect(classifyAccountSource(undefined, ctx)).toBe('unknown');
    expect(classifyAccountSource('invalid', ctx)).toBe('unknown');
  });

  it('keeps opaque history, unknown, third-party and unauthorized orgs non-eligible by default', () => {
    expect(isAccountSourceClassEligible(undefined)).toBe(false);
    expect(isAccountSourceClassEligible('unknown')).toBe(false);
    expect(isAccountSourceClassEligible('third-party')).toBe(false);
    expect(isAccountSourceClassEligible('own-personal')).toBe(false);
    expect(isAccountSourceClassEligible('org-authorized')).toBe(false);

    expect(isAccountSourceClassEligible('own-personal', { allowOwnPersonal: true })).toBe(true);
    expect(isAccountSourceClassEligible('org-authorized', { allowOwnPersonal: true })).toBe(false);
    expect(isAccountSourceClassEligible('org-authorized', { allowAuthorizedOrgs: true })).toBe(
      true,
    );
    expect(
      isAccountSourceClassEligible('third-party', {
        allowOwnPersonal: true,
        allowAuthorizedOrgs: true,
      }),
    ).toBe(false);
    expect(
      isAccountSourceClassEligible(undefined, {
        allowOwnPersonal: true,
        allowAuthorizedOrgs: true,
      }),
    ).toBe(false);
  });

  it('stamps sourceClass on new account events, preserves cross-class dedup, and never leaks repo/org names', async () => {
    const transport: Transport = async (req) => {
      if (req.url === '/search/commits') {
        return ok({
          total_count: 3,
          incomplete_results: false,
          items: [
            {
              sha: 'sha-known-repo',
              commit: { author: { date: '2026-12-01T12:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'me/own-repo' },
            },
            {
              sha: 'sha-org-auth',
              commit: { author: { date: '2026-12-02T12:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'auth-org/secret-proj' },
            },
            {
              sha: 'sha-third-party',
              commit: { author: { date: '2026-12-03T12:00:00Z' } },
              author: { login: 'me' },
              committer: { login: 'me' },
              repository: { full_name: 'stranger/repo' },
            },
          ],
        });
      }
      if (req.url === '/search/issues') {
        const q = String(req.params?.q ?? '');
        if (q.includes('reviewed-by:')) {
          return ok({
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                id: 301,
                number: 11,
                repository_url: 'https://api.github.com/repos/auth-org/secret-proj',
                created_at: '2026-12-01T10:00:00Z',
                updated_at: '2026-12-02T10:00:00Z',
                user: { login: 'colleague' },
              },
            ],
          });
        }
        return ok({
          total_count: 2,
          incomplete_results: false,
          items: [
            {
              id: 101,
              number: 1,
              repository_url: 'https://api.github.com/repos/me/own-disclosed',
              created_at: '2026-12-01T10:00:00Z',
              updated_at: '2026-12-01T10:00:00Z',
              user: { login: 'me' },
            },
            {
              id: 102,
              number: 2,
              repository_url: 'https://api.github.com/repos/auth-org/secret-proj',
              created_at: '2026-12-02T10:00:00Z',
              updated_at: '2026-12-02T10:00:00Z',
              user: { login: 'me' },
            },
          ],
        });
      }
      if (req.url.endsWith('/reviews')) {
        return ok([
          {
            id: 9001,
            state: 'APPROVED',
            submitted_at: '2026-12-02T11:00:00Z',
            user: { login: 'me' },
          },
        ]);
      }
      return ok([]);
    };

    const budget = createBudget({ rest: 50, graphql: 10 });
    const client = createGithubClient({
      transport: budgetedTransport(transport, budget),
      env: { sleep: async () => undefined, random: () => 0.5, now: Date.now },
    });
    const opts = {
      login: 'me',
      who: WHO,
      ownDisclosedRepoFullNames: new Set(['me/own-disclosed']),
      authorizedOrgLogins: new Set(['auth-org']),
    };
    const known = async (refs: Array<{ id: string; occurredAt: string }>) =>
      new Map(
        refs
          .filter((r) => r.id.endsWith(':sha-known-repo'))
          .map((r) => [
            r.id,
            {
              id: r.id,
              kind: 'commit.authored' as const,
              occurredAt: r.occurredAt,
              sourceId: 'repo:1',
              updatedAt: r.occurredAt,
            },
          ]),
      );

    const req = {
      sourceId: 'account:me',
      window: { from: '2026-12-01T00:00:00Z', to: '2026-12-05T00:00:00Z' },
      cursor: null,
      budget,
      known,
    };

    const commits = await accountCommitsCollector(client, opts).collect(req);
    expect(commits.events.map((e) => [e.id, e.sourceClass])).toEqual([
      ['commit.authored:global:sha-org-auth', 'org-authorized'],
      ['commit.authored:global:sha-third-party', 'third-party'],
    ]);

    const prs = await accountPrsCollector(client, opts).collect(req);
    expect(prs.events.every((e) => e.sourceClass === 'org-authorized')).toBe(true);
    expect(prs.events.some((e) => e.id.endsWith(':101'))).toBe(false);

    const issues = await accountIssuesCollector(client, opts).collect(req);
    expect(issues.events.every((e) => e.sourceClass === 'org-authorized')).toBe(true);

    const reviews = await accountReviewsCollector(client, opts).collect(req);
    expect(reviews.events.map((e) => e.sourceClass)).toEqual(['org-authorized']);

    const serialized = JSON.stringify([
      ...commits.events,
      ...prs.events,
      ...issues.events,
      ...reviews.events,
    ]);
    expect(serialized).not.toMatch(/auth-org|secret-proj|stranger|own-disclosed|own-repo/);
  });

  it('adversarial gate: account-activity stays blocked without allowLocalOnly and unavailable stays distinct from zero', () => {
    const base = structuredClone(syntheticFixtures()['full']!);
    const accountCandidate = {
      ...base,
      synthetic: false,
      dataScope: 'private-aggregates' as const,
      activityScope: 'account-activity' as const,
      localOnly: true as const,
    };
    expect(() =>
      publishDataset(accountCandidate, { authorized: true }, { previous: 'first-publication' }),
    ).toThrow(PrivacyError);

    const unavailableOfficial = {
      ...base,
      synthetic: false,
      dataScope: 'private-aggregates' as const,
      granularity: {
        day: 'unavailable' as const,
        month: 'available' as const,
        year: 'available' as const,
      },
      periods: base.periods
        .filter((p) => p.period.granularity !== 'day')
        .map((p) => ({
          ...p,
          metrics: {
            ...p.metrics,
            officialContributions:
              p.state === 'future'
                ? p.metrics.officialContributions
                : { status: 'unavailable' as const, value: null },
          },
        })),
    };
    const approved = publishDataset(
      unavailableOfficial,
      { authorized: true },
      { previous: 'first-publication' },
    );
    expect(approved.periods[0]!.metrics.officialContributions).toEqual({
      status: 'unavailable',
      value: null,
    });
  });
});
