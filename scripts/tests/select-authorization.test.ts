import { describe, expect, it } from 'vitest';
import { validateSelectedAuthorization } from '../ops/select-authorization.js';

const baseDefault = {
  login: 'byetevinn',
  emails: [],
  excludedLogins: [],
  authorized: true,
  collect: ['repo:byetevinn/public-a'],
  disclose: ['repo:byetevinn/public-a'],
  baselines: { 'repo:byetevinn/public-a': { private: false, ownerLogin: 'byetevinn' } },
  gitPaths: {},
  dailyGranularity: true,
  officialAggregate: 'withheld',
  branches: [],
  purpose: 'public',
  accountActivity: false,
  discloseOwnPrivateAggregates: false,
  discloseAccountAggregates: false,
  authorizedOrgs: [],
};

const baseAccount = {
  ...baseDefault,
  collect: ['repo:byetevinn/public-a', 'account:byetevinn'],
  disclose: ['repo:byetevinn/public-a', 'account:byetevinn'],
  dailyGranularity: false,
  discloseAccountAggregates: true,
  authorizedOrgs: ['consent-org'],
};

describe('select-authorization', () => {
  it('uses original authorization when account-aggregates flag is off', () => {
    const res = validateSelectedAuthorization({
      accountAggregates: false,
      defaultAuthRaw: JSON.stringify(baseDefault),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.mode).toBe('default');
      expect(res.summary.discloseAccountAggregates).toBe(false);
      expect(JSON.stringify(res.summary)).not.toContain('public-a');
      expect(JSON.stringify(res.summary)).not.toContain('consent-org');
    }
  });

  it('fails closed without silent fallback when account-aggregates is on and secret is missing', () => {
    const res = validateSelectedAuthorization({
      accountAggregates: true,
      defaultAuthRaw: JSON.stringify(baseDefault),
    });
    expect(res).toEqual({
      ok: false,
      error: 'BYETEVINN_ACCOUNT_AUTHORIZATION_JSON missing (no silent fallback)',
    });
  });

  it('validates account-aggregates invariants strictly and returns sanitized counts only', () => {
    expect(
      validateSelectedAuthorization({
        accountAggregates: true,
        accountAuthRaw: JSON.stringify({ ...baseAccount, accountActivity: true }),
      }),
    ).toEqual({ ok: false, error: 'accountActivity must be false' });

    expect(
      validateSelectedAuthorization({
        accountAggregates: true,
        accountAuthRaw: JSON.stringify({ ...baseAccount, dailyGranularity: true }),
      }),
    ).toMatchObject({ ok: true, summary: { dailyGranularity: true } });

    expect(
      validateSelectedAuthorization({
        accountAggregates: true,
        accountAuthRaw: JSON.stringify({ ...baseAccount, gitPaths: { 'repo:a': '/tmp/a' } }),
      }),
    ).toEqual({ ok: false, error: 'gitPaths must be empty' });

    const ok = validateSelectedAuthorization({
      accountAggregates: true,
      accountAuthRaw: JSON.stringify(baseAccount),
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.summary).toEqual({
        mode: 'account-aggregates',
        purpose: 'public',
        authorized: true,
        accountActivity: false,
        discloseAccountAggregates: true,
        dailyGranularity: false,
        collectCount: 2,
        discloseCount: 2,
        baselinesCount: 1,
        authorizedOrgsCount: 1,
        gitPathsCount: 0,
      });
    }
  });
});
