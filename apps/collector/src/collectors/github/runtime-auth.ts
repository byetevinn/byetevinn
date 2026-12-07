import { z } from 'zod';
import { canCollect, type Baseline, type InventoryEntry } from '@byetevinn/collection';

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
    /** Explicitly authorized organization logins for incremental account-activity classification. */
    authorizedOrgs: z.array(z.string().min(1)).default([]),
  })
  .strict();

export type AuthorizationFile = z.infer<typeof AuthorizationFileSchema>;

/** True when all disclosed `repo:` entries are in `collect`, have matching baselines, and belong to `auth.login` with consent. */
export function areAllDisclosedReposOwnedByLogin(
  collect: ReadonlySet<string>,
  disclose: ReadonlySet<string>,
  byKey: ReadonlyMap<string, InventoryEntry>,
  auth: AuthorizationFile,
): boolean {
  const repos = [...disclose].filter((k) => k.startsWith('repo:'));
  return (
    repos.length > 0 &&
    !disclose.has(`account:${auth.login}`) &&
    repos.every((k) => {
      const e = byKey.get(k);
      const b = auth.baselines[k];
      if (!e || !b) return false;
      const collectionAuthorized =
        collect.has(k) || ((e.fork || e.disabled || !canCollect(e)) && auth.collect.includes(k));
      return (
        collectionAuthorized &&
        e.ownerLogin === auth.login &&
        b.ownerLogin === auth.login &&
        b.private === e.private &&
        (!e.private || auth.discloseOwnPrivateAggregates)
      );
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
