import { AuthorizationFileSchema } from '../../apps/collector/src/collectors/github/runtime-auth.js';

type Auth = ReturnType<typeof AuthorizationFileSchema.parse>;

export interface DeriveOptions {
  /** Explicit acknowledgement of the official-calendar limitation (never implied). */
  acknowledgeOfficial?: boolean;
  /** Explicit opt-in to disclose verified, non-identifying account-first aggregates (`purpose: public`). */
  allowAccountAggregates?: boolean;
  /** Override for aggregated daily granularity (defaults to local setting). */
  dailyGranularity?: boolean;
}

export interface DeriveSummary {
  collect: number;
  disclose: number;
  privateRepos: number;
  dropped: { account: number; gitPaths: number };
}

export class DeriveError extends Error {}

const isRepo = (k: string): boolean => k.startsWith('repo:');

/**
 * Builds the REMOTE (publishable) authorization from the maintainer's local one, fail-closed:
 * purpose `public`, no account activity, no daily granularity, no local paths, official calendar
 * withheld unless acknowledged, and own private aggregates only for repos whose baseline proves
 * private + owned by the login. Never prints or logs values; callers report counts only.
 */
export function deriveRemoteAuthorization(
  input: unknown,
  opts: DeriveOptions = {},
): { auth: Auth; summary: DeriveSummary } {
  const local = AuthorizationFileSchema.parse(input);
  if (!local.authorized) throw new DeriveError('local authorization is not authorized');
  const keepAccount = opts.allowAccountAggregates === true && local.accountActivity === true;
  const keep = (k: string): boolean => keepAccount || !k.startsWith('account:');
  const collect = local.collect.filter(keep);
  const disclose = local.disclose.filter(keep);
  if (disclose.some((k) => !collect.includes(k)))
    throw new DeriveError('disclose is not within collect');
  const baselines: Auth['baselines'] = {};
  let privateRepos = 0;
  for (const k of collect.filter(isRepo)) {
    const b = local.baselines[k];
    if (!b) throw new DeriveError('repository without baseline');
    if (b.ownerLogin !== local.login) throw new DeriveError('repository not owned by the login');
    if (b.private) privateRepos++;
    baselines[k] = b;
  }
  for (const [k, b] of Object.entries(local.baselines))
    if (k.startsWith('official:') && collect.includes(k)) baselines[k] = b;
  const auth: Auth = {
    ...local,
    collect,
    disclose,
    baselines,
    gitPaths: {},
    dailyGranularity: opts.dailyGranularity ?? local.dailyGranularity,
    officialAggregate: opts.acknowledgeOfficial ? 'acknowledged' : 'withheld',
    purpose: 'public',
    accountActivity: false,
    discloseOwnPrivateAggregates: privateRepos > 0,
    discloseAccountAggregates: keepAccount && disclose.some((k) => k.startsWith('account:')),
    authorizedOrgs: keepAccount ? local.authorizedOrgs : [],
  };
  AuthorizationFileSchema.parse(auth);
  return {
    auth,
    summary: {
      collect: collect.length,
      disclose: disclose.length,
      privateRepos,
      dropped: {
        account: local.collect.length - collect.length,
        gitPaths: Object.keys(local.gitPaths).length,
      },
    },
  };
}
