import { z } from 'zod';
import { canCollect, type Baseline, type InventoryEntry } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { Budget } from '../../collectors/types.js';
import { splitName } from './common.js';
import { orgRef } from './account-classify.js';

/** Maintainer-owned authorization, kept in PRIVATE state (`authorization.json`); never created by the tool. */
export const AuthorizationFileSchema = z
  .object({
    login: z.string().regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/),
    emails: z.array(z.string()).default([]),
    excludedLogins: z.array(z.string()).default([]),
    /** Explicit maintainer authorization for aggregated disclosure. */
    authorized: z.boolean(),
    collect: z.array(z.string()),
    disclose: z.array(z.string()),
    /** Facts each disclosure was authorized under (visibility, owner). */
    baselines: z.record(
      z.string(),
      z.object({ private: z.boolean(), ownerLogin: z.string() }).strict(),
    ),
    /** Optional authorized local clones (absolute paths) used as the diff fallback; never published. */
    gitPaths: z.record(z.string(), z.string()).default({}),
    /** Daily cells are published only if requested here AND every disclosed source is public. */
    dailyGranularity: z.boolean().default(false),
    /**
     * The official contribution calendar is an aggregate that may include sources the credential can
     * see but that were never individually authorized, and the API cannot delimit its origin. It is
     * therefore NEVER disclosed because `official:<login>` is allowlisted: the maintainer must also
     * acknowledge that limitation here. Default: withheld.
     */
    officialAggregate: z.enum(['withheld', 'acknowledged']).default('withheld'),
    /** Extra authorized branches read besides the default one. */
    branches: z.array(z.string().regex(/^[A-Za-z0-9._\/-]{1,100}$/)).default([]),
    /** Purpose isolation: `public` never discloses private repos unless opted in; `local-only` is non-publishable. */
    purpose: z.enum(['public', 'local-only']).default('public'),
    /** Account-first Search coverage (commits/PRs/issues/reviews across accessible org/private repos); strictly local-only. */
    accountActivity: z.boolean().default(false),
    /** Explicit opt-in to disclose aggregated metrics from own allowlisted private repos without daily granularity. */
    discloseOwnPrivateAggregates: z.boolean().default(false),
    /** Explicit opt-in to disclose verified, non-identifying account-first aggregates in `public` purpose. */
    discloseAccountAggregates: z.boolean().default(false),
    /** Explicitly authorized organization logins for incremental account-activity classification. */
    authorizedOrgs: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type AuthorizationFile = z.infer<typeof AuthorizationFileSchema>;

/**
 * True when every disclosed source is explicitly authorized for aggregated own-productivity
 * disclosure: own repos (public or private with `discloseOwnPrivateAggregates`), public repos,
 * authorized org repos, and/or `account:<login>` with `discloseAccountAggregates` in `public` mode.
 */
export function areAllDisclosedReposOwnedByLogin(
  collect: ReadonlySet<string>,
  disclose: ReadonlySet<string>,
  byKey: ReadonlyMap<string, InventoryEntry>,
  auth: AuthorizationFile,
): boolean {
  const repos = [...disclose].filter((k) => k.startsWith('repo:'));
  const accountKey = `account:${auth.login}`;
  const hasAccount = disclose.has(accountKey);
  const accountAllowed =
    !hasAccount || (auth.purpose === 'public' && auth.discloseAccountAggregates);
  const authorizedOrgs = new Set(auth.authorizedOrgs.map((o) => o.toLowerCase()));
  return (
    (repos.length > 0 || (hasAccount && accountAllowed)) &&
    accountAllowed &&
    repos.every((k) => {
      const e = byKey.get(k);
      const b = auth.baselines[k];
      if (!e || !b) return false;
      const collectionAuthorized =
        collect.has(k) || ((e.fork || e.disabled || !canCollect(e)) && auth.collect.includes(k));
      if (!collectionAuthorized || b.private !== e.private || b.ownerLogin !== e.ownerLogin) {
        return false;
      }
      if (!e.private) return true;
      const isOwn = e.ownerLogin.toLowerCase() === auth.login.toLowerCase();
      const isAuthorizedOrg = authorizedOrgs.has(e.ownerLogin.toLowerCase());
      return auth.discloseOwnPrivateAggregates && (isOwn || isAuthorizedOrg);
    })
  );
}

/** Filters allowlisted repository keys for disclosure according to purpose and ownership isolation. */
export function filterDisclosedRepos(
  rawDisclose: Iterable<string>,
  byKey: ReadonlyMap<string, InventoryEntry>,
  baselines: ReadonlyMap<string, Baseline>,
  auth: AuthorizationFile,
): Set<string> {
  return new Set(
    [...rawDisclose].filter((k) => {
      const e = byKey.get(k);
      if (!e) return false;
      if (auth.purpose === 'local-only') return e.ownerLogin === auth.login;
      const b = baselines.get(k);
      if (e.private === false && b?.private === false) return true;
      return (
        auth.discloseOwnPrivateAggregates &&
        e.private === true &&
        b?.private === true &&
        e.ownerLogin === auth.login &&
        b.ownerLogin === auth.login
      );
    }),
  );
}

const RepoVisibilitySchema = z.object({ private: z.boolean() });

/** Cached per-run repository visibility lookup; fails closed (`undefined`) on errors or low budget. */
export function createRepoVisibilityLookup(
  client: GithubClient,
  byKey: ReadonlyMap<string, InventoryEntry>,
  budget: Budget,
): (repoFullName: string) => Promise<boolean | undefined> {
  const byFull = new Map<string, boolean>();
  for (const e of byKey.values()) byFull.set(e.fullName.toLowerCase(), e.private);
  const pending = new Map<string, Promise<boolean | undefined>>();
  return (repoFullName: string) => {
    const key = repoFullName.toLowerCase();
    if (byFull.has(key)) return Promise.resolve(byFull.get(key));
    const inflight = pending.get(key);
    if (inflight) return inflight;
    const parts = splitName(repoFullName);
    if (!parts || budget.remaining() <= 1) return Promise.resolve(undefined);
    const p = client
      .rest(`/repos/${parts[0]}/${parts[1]}`, {}, RepoVisibilitySchema)
      .then((res) => {
        byFull.set(key, res.data.private);
        return res.data.private;
      })
      .catch(() => undefined);
    pending.set(key, p);
    return p;
  };
}

/** Resolves `sourceClassPolicy` for `public` account-first aggregated mode, or `undefined`. */
export function accountSourceClassPolicy(auth: AuthorizationFile) {
  if (auth.purpose !== 'public' || !auth.discloseAccountAggregates) return undefined;
  return {
    allowOwnPersonal: auth.discloseOwnPrivateAggregates,
    allowAuthorizedOrgs: auth.authorizedOrgs.length > 0,
    allowedOrgRefs: auth.authorizedOrgs.map((o) => orgRef(o)).sort(),
    allowThirdPartyPublic: true,
  };
}

/** Compact non-sensitive inventory summary for `LiveReport`. */
export function summarizeInventory(
  total: number,
  diff: {
    added: readonly unknown[];
    inaccessible: readonly unknown[];
    visibilityChanged: readonly unknown[];
    ownerChanged: readonly unknown[];
  },
) {
  return {
    total,
    added: diff.added.length,
    inaccessible: diff.inaccessible.length,
    visibilityChanged: diff.visibilityChanged.length,
    ownerChanged: diff.ownerChanged.length,
  };
}
