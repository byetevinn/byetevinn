import type { SourceClass } from '@byetevinn/collection';
import { splitName } from './common.js';

export interface AccountClassifyContext {
  login: string;
  ownDisclosedRepoFullNames?: ReadonlySet<string>;
  authorizedOrgLogins?: ReadonlySet<string>;
}

/**
 * Classifies an account-search item at response time into a non-identifying `SourceClass`.
 * Never stores repository or organization names on the returned label; defaults fail-closed to
 * `unknown` when ownership cannot be determined.
 */
export function classifyAccountSource(
  repoFullName: string | undefined,
  ctx: AccountClassifyContext,
): SourceClass {
  const parts = splitName(repoFullName);
  if (!parts) return 'unknown';
  const [owner] = parts;
  if (owner.toLowerCase() === ctx.login.toLowerCase()) return 'own-personal';
  if (repoFullName && ctx.ownDisclosedRepoFullNames?.has(repoFullName)) return 'own-personal';
  if (ctx.authorizedOrgLogins?.has(owner.toLowerCase())) return 'org-authorized';
  return 'third-party';
}

export interface SourceClassPolicy {
  allowOwnPersonal?: boolean;
  allowAuthorizedOrgs?: boolean;
}

/**
 * Fail-closed eligibility check for a `SourceClass`. Unclassified opaque history (`undefined`),
 * `unknown`, and `third-party` are never eligible; `own-personal` and `org-authorized` require
 * explicit opt-in flags.
 */
export function isAccountSourceClassEligible(
  sourceClass: SourceClass | undefined,
  policy: SourceClassPolicy = {},
): boolean {
  if (sourceClass === 'own-personal') return policy.allowOwnPersonal === true;
  if (sourceClass === 'org-authorized') return policy.allowAuthorizedOrgs === true;
  return false;
}
