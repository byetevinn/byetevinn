import { createHash } from 'node:crypto';
import type { Identity, SourceClass } from '@byetevinn/collection';
import type { CommitCodeEnrichOptions } from './account-code.js';
import { splitName } from './common.js';

const refHash = (prefix: string, value: string): string =>
  `${prefix}:${createHash('sha256').update(value.toLowerCase()).digest('hex').slice(0, 16)}`;

/** Opaque non-identifying organization provenance reference (private state only). */
export const orgRef = (orgLogin: string): string => refHash('org', orgLogin);

/** Opaque non-identifying provenance reference for an account-classified event. */
export function sourceRefFor(
  sourceClass: SourceClass,
  repoFullName: string | undefined,
  login: string,
): string | undefined {
  if (sourceClass === 'own-personal') return refHash('own', login);
  if (sourceClass === 'org-authorized') {
    const parts = splitName(repoFullName);
    return parts ? orgRef(parts[0]) : undefined;
  }
  if (sourceClass === 'third-party-public' && repoFullName) return refHash('pub', repoFullName);
  return undefined;
}

export interface AccountClassifyContext {
  login: string;
  ownDisclosedRepoFullNames?: ReadonlySet<string>;
  authorizedOrgLogins?: ReadonlySet<string>;
  isRepoPrivate?: (repoFullName: string) => Promise<boolean | undefined>;
}

export interface AccountCollectorOptions extends AccountClassifyContext {
  who: Identity;
  enrichCodeStats?: CommitCodeEnrichOptions | undefined;
  /** When true (used by provenance probe), does not skip `ownDisclosedRepoFullNames` in Search results. */
  includeOwnDisclosed?: boolean;
}

/** Classifies a repository, resolving visibility lazily only for non-own/non-org repos. */
export async function classifyAccountSourceAsync(
  repoFullName: string | undefined,
  ctx: AccountClassifyContext,
  knownPrivate?: boolean,
): Promise<SourceClass> {
  const initial = classifyAccountSource(repoFullName, ctx, knownPrivate);
  if (
    initial !== 'third-party' ||
    knownPrivate !== undefined ||
    !repoFullName ||
    !ctx.isRepoPrivate
  )
    return initial;
  const isPriv = await ctx.isRepoPrivate(repoFullName);
  return classifyAccountSource(repoFullName, ctx, isPriv);
}

/**
 * Classifies an account-search item at response time into a non-identifying `SourceClass`.
 * Never stores repository or organization names on the returned label; defaults fail-closed to
 * `unknown` when ownership cannot be determined.
 */
export function classifyAccountSource(
  repoFullName: string | undefined,
  ctx: AccountClassifyContext,
  isPrivate?: boolean,
): SourceClass {
  const parts = splitName(repoFullName);
  if (!parts) return 'unknown';
  const [owner] = parts;
  if (owner.toLowerCase() === ctx.login.toLowerCase()) return 'own-personal';
  if (repoFullName && ctx.ownDisclosedRepoFullNames?.has(repoFullName)) return 'own-personal';
  if (ctx.authorizedOrgLogins?.has(owner.toLowerCase())) return 'org-authorized';
  if (isPrivate === false) return 'third-party-public';
  return 'third-party';
}

export interface SourceClassPolicy {
  allowOwnPersonal?: boolean;
  allowAuthorizedOrgs?: boolean;
  allowedOrgRefs?: readonly string[];
  allowThirdPartyPublic?: boolean;
  quarantinedRefs?: readonly string[];
}

/**
 * Fail-closed eligibility check for a `SourceClass`. Unclassified opaque history (`undefined`),
 * `unknown`, and private/unverified `third-party` are never eligible; `own-personal`,
 * `org-authorized` (scoped by `sourceRef` when `allowedOrgRefs` is provided), and verified
 * `third-party-public` (unless quarantined in `quarantinedRefs`) require explicit opt-in flags.
 */
export function isAccountSourceClassEligible(
  sourceClass: SourceClass | undefined,
  policy: SourceClassPolicy = {},
  sourceRef?: string,
): boolean {
  if (sourceClass === 'own-personal') return policy.allowOwnPersonal === true;
  if (sourceClass === 'org-authorized') {
    if (policy.allowedOrgRefs !== undefined) {
      return Boolean(sourceRef && policy.allowedOrgRefs.includes(sourceRef));
    }
    return policy.allowAuthorizedOrgs === true;
  }
  if (sourceClass === 'third-party-public') {
    if (policy.allowThirdPartyPublic !== true) return false;
    return !sourceRef || !policy.quarantinedRefs?.includes(sourceRef);
  }
  return false;
}
