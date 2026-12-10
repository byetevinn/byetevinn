import { describe, expect, it } from 'vitest';
import { DeriveError, deriveRemoteAuthorization } from '../ops/derive-authorization.js';

const base = {
  login: 'me',
  authorized: true,
  collect: ['repo:1', 'repo:2', 'official:me', 'account:me'],
  disclose: ['repo:1', 'repo:2', 'official:me', 'account:me'],
  baselines: {
    'repo:1': { private: false, ownerLogin: 'me' },
    'repo:2': { private: true, ownerLogin: 'me' },
    'official:me': { private: false, ownerLogin: 'me' },
  },
  gitPaths: { 'repo:1': '/x' },
  dailyGranularity: true,
  officialAggregate: 'acknowledged',
  purpose: 'local-only',
  accountActivity: true,
  authorizedOrgs: ['some-org'],
};

describe('deriveRemoteAuthorization (fail-closed)', () => {
  it('drops account and paths; preserves daily; public purpose; official withheld by default; private opt-in', () => {
    const { auth, summary } = deriveRemoteAuthorization(base);
    expect(auth.collect.some((k) => k.startsWith('account:'))).toBe(false);
    expect(auth.disclose.some((k) => k.startsWith('account:'))).toBe(false);
    expect(auth).toMatchObject({
      purpose: 'public',
      accountActivity: false,
      dailyGranularity: true,
      officialAggregate: 'withheld',
      discloseOwnPrivateAggregates: true,
      gitPaths: {},
      authorizedOrgs: [],
    });
    expect(summary).toEqual({
      collect: 3,
      disclose: 3,
      privateRepos: 1,
      dropped: { account: 1, gitPaths: 1 },
    });
  });
  it('acknowledges the official calendar only when asked', () => {
    expect(
      deriveRemoteAuthorization(base, { acknowledgeOfficial: true }).auth.officialAggregate,
    ).toBe('acknowledged');
  });
  it('refuses repos not owned by the login, without baseline, or disclose outside collect', () => {
    const other = {
      ...base,
      baselines: { ...base.baselines, 'repo:2': { private: true, ownerLogin: 'org' } },
    };
    expect(() => deriveRemoteAuthorization(other)).toThrow(DeriveError);
    const rest = {
      'repo:1': base.baselines['repo:1'],
      'official:me': base.baselines['official:me'],
    };
    expect(() => deriveRemoteAuthorization({ ...base, baselines: rest })).toThrow(DeriveError);
    expect(() =>
      deriveRemoteAuthorization({ ...base, disclose: [...base.disclose, 'repo:9'] }),
    ).toThrow(DeriveError);
    expect(() => deriveRemoteAuthorization({ ...base, authorized: false })).toThrow(DeriveError);
  });
  it('no private opt-in when there are no private repos', () => {
    const pub = { ...base, collect: ['repo:1'], disclose: ['repo:1'] };
    expect(deriveRemoteAuthorization(pub).auth.discloseOwnPrivateAggregates).toBe(false);
  });
  it('output never contains the secret-bearing local-only markers', () => {
    expect(JSON.stringify(deriveRemoteAuthorization(base).auth)).not.toMatch(
      /account:|local-only|\/x/,
    );
  });

  it('preserves account-first aggregated opt-in when allowAccountAggregates is requested', () => {
    const { auth, summary } = deriveRemoteAuthorization(base, {
      acknowledgeOfficial: true,
      allowAccountAggregates: true,
    });
    expect(auth).toMatchObject({
      purpose: 'public',
      accountActivity: false,
      dailyGranularity: true,
      officialAggregate: 'acknowledged',
      discloseOwnPrivateAggregates: true,
      discloseAccountAggregates: true,
      authorizedOrgs: ['some-org'],
    });
    expect(auth.collect).toContain('account:me');
    expect(auth.disclose).toContain('account:me');
    expect(summary.dropped.account).toBe(0);
  });
});
