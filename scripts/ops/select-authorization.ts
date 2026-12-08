import { parseArgs } from 'node:util';
import {
  AuthorizationFileSchema,
  type AuthorizationFile,
} from '../../apps/collector/src/collectors/github/runtime-auth.js';

export interface AuthSelectionSummary {
  mode: 'default' | 'account-aggregates';
  purpose: 'public' | 'local-only';
  authorized: boolean;
  accountActivity: boolean;
  discloseAccountAggregates: boolean;
  dailyGranularity: boolean;
  collectCount: number;
  discloseCount: number;
  baselinesCount: number;
  authorizedOrgsCount: number;
  gitPathsCount: number;
}

/**
 * Validates the explicitly selected authorization JSON without silent fallback and returns
 * sanitized counts/categories only (never repository names, org logins, or raw credentials).
 */
export function validateSelectedAuthorization(opts: {
  accountAggregates: boolean;
  defaultAuthRaw?: string;
  accountAuthRaw?: string;
}):
  | { ok: true; auth: AuthorizationFile; summary: AuthSelectionSummary }
  | { ok: false; error: string } {
  const raw = opts.accountAggregates ? opts.accountAuthRaw : opts.defaultAuthRaw;
  if (!raw || raw.trim().length === 0) {
    return {
      ok: false,
      error: opts.accountAggregates
        ? 'BYETEVINN_ACCOUNT_AUTHORIZATION_JSON missing (no silent fallback)'
        : 'BYETEVINN_AUTHORIZATION_JSON missing',
    };
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'authorization JSON is not valid JSON' };
  }
  const parsed = AuthorizationFileSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return { ok: false, error: 'authorization JSON failed schema validation' };
  }
  const auth = parsed.data;
  if (opts.accountAggregates) {
    const accountKey = `account:${auth.login}`;
    if (auth.purpose !== 'public') return { ok: false, error: 'purpose must be public' };
    if (!auth.authorized) return { ok: false, error: 'authorized must be true' };
    if (auth.accountActivity) return { ok: false, error: 'accountActivity must be false' };
    if (!auth.discloseAccountAggregates) {
      return { ok: false, error: 'discloseAccountAggregates must be true' };
    }
    if (auth.dailyGranularity) return { ok: false, error: 'dailyGranularity must be false' };
    if (Object.keys(auth.gitPaths).length > 0) {
      return { ok: false, error: 'gitPaths must be empty' };
    }
    if (!auth.collect.includes(accountKey) || !auth.disclose.includes(accountKey)) {
      return { ok: false, error: 'account key must be present in collect and disclose' };
    }
  }
  return {
    ok: true,
    auth,
    summary: {
      mode: opts.accountAggregates ? 'account-aggregates' : 'default',
      purpose: auth.purpose,
      authorized: auth.authorized,
      accountActivity: auth.accountActivity,
      discloseAccountAggregates: auth.discloseAccountAggregates,
      dailyGranularity: auth.dailyGranularity,
      collectCount: auth.collect.length,
      discloseCount: auth.disclose.length,
      baselinesCount: Object.keys(auth.baselines).length,
      authorizedOrgsCount: auth.authorizedOrgs.length,
      gitPathsCount: Object.keys(auth.gitPaths).length,
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      'account-aggregates': { type: 'boolean', default: false },
    },
  });
  const accountAggregates =
    values['account-aggregates'] === true || process.env['BYETEVINN_ACCOUNT_AGGREGATES'] === 'true';
  const res = validateSelectedAuthorization({
    accountAggregates,
    ...(process.env['BYETEVINN_AUTHORIZATION_JSON'] !== undefined && {
      defaultAuthRaw: process.env['BYETEVINN_AUTHORIZATION_JSON'],
    }),
    ...(process.env['BYETEVINN_ACCOUNT_AUTHORIZATION_JSON'] !== undefined && {
      accountAuthRaw: process.env['BYETEVINN_ACCOUNT_AUTHORIZATION_JSON'],
    }),
  });
  if (!res.ok) {
    console.error(`select-authorization: ${res.error}`);
    process.exit(3);
  }
  console.log(JSON.stringify(res.summary));
}
