import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { InventoryEntry, NormalizedEvent } from '@byetevinn/collection';
import type { Budget } from '../collectors/types.js';
import {
  classifyAccountSourceAsync,
  isAccountSourceClassEligible,
  sourceRefFor,
} from '../collectors/github/account-classify.js';
import { IssueSearchSchema, repoFullNameFromApiUrl } from '../collectors/github/account-search.js';
import {
  accountSourceClassPolicy,
  createRepoVisibilityLookup,
  type AuthorizationFile,
} from '../collectors/github/runtime-auth.js';
import type { ProvenanceProbe, ProvenanceProbeResult } from './reclassify-legacy.js';

export interface LiveProbeOptions {
  auth: AuthorizationFile;
  client: GithubClient;
  inventory: readonly InventoryEntry[];
  budget: Budget;
  quarantinedRefs?: readonly string[];
}

function numericIdOf(id: string): number | null {
  const tail = id.slice(id.lastIndexOf(':') + 1);
  return /^\d{1,16}$/.test(tail) ? Number(tail) : null;
}

/**
 * Operational `ProvenanceProbe` backed by the active `AuthorizationFile`, inventory, and targeted
 * GitHub API lookups (never infers allowlists from persisted events; never resolves ambiguous
 * equivalence). Transient/budget limits return `retryable`.
 */
export function createLiveProvenanceProbe(opts: LiveProbeOptions): ProvenanceProbe {
  const { auth, client, inventory, budget, quarantinedRefs = [] } = opts;
  const policy = accountSourceClassPolicy(auth);
  const byKey = new Map(inventory.map((e) => [e.key, e]));
  const isRepoPrivate = createRepoVisibilityLookup(client, byKey, budget);
  const ownDisclosedRepoFullNames = new Set(
    auth.disclose
      .filter((k) => k.startsWith('repo:'))
      .map((k) => byKey.get(k)?.fullName)
      .filter((x): x is string => Boolean(x)),
  );
  const classifyCtx = {
    login: auth.login,
    ownDisclosedRepoFullNames,
    authorizedOrgLogins: new Set(auth.authorizedOrgs.map((o) => o.toLowerCase())),
    isRepoPrivate,
  };
  const daySearchCache = new Map<string, Map<number, string>>();

  async function lookupIssueRepoByDay(
    isPr: boolean,
    day: string,
    numericId: number,
  ): Promise<{ repo?: string; retryable?: boolean }> {
    const cacheKey = `${isPr ? 'pr' : 'issue'}:${day}`;
    let map = daySearchCache.get(cacheKey);
    if (!map) {
      if (budget.remaining() <= 1) return { retryable: true };
      const q = `${isPr ? 'is:pr' : 'is:issue'} author:${auth.login} ${isPr ? '' : ''}created:${day}..${day}`;
      try {
        const res = await client.rest(
          '/search/issues',
          { q, per_page: 100, page: 1 },
          IssueSearchSchema,
        );
        if (res.data.incomplete_results) return { retryable: true };
        map = new Map<number, string>();
        for (const item of res.data.items) {
          const full = repoFullNameFromApiUrl(item.repository_url);
          if (full) map.set(item.id, full);
        }
        daySearchCache.set(cacheKey, map);
      } catch (e) {
        if (
          e instanceof GithubError &&
          (e.status === 403 || e.status === 429 || (e.status !== null && e.status >= 500))
        ) {
          return { retryable: true };
        }
        return {};
      }
    }
    const repo = map.get(numericId);
    return repo ? { repo } : {};
  }

  return async (ev: NormalizedEvent): Promise<ProvenanceProbeResult> => {
    if (!policy) return { kind: 'restricted', reason: 'account-aggregates-not-authorized' };
    if (budget.remaining() <= 1) return { kind: 'retryable', reason: 'budget-exhausted' };

    const isPr = ev.kind.startsWith('pr.');
    const isIssue = ev.kind.startsWith('issue.');
    if (!isPr && !isIssue) {
      return { kind: 'restricted', reason: 'opaque-non-issue-event' };
    }
    const numId = numericIdOf(ev.id);
    if (numId === null) return { kind: 'restricted', reason: 'opaque-event-id' };

    const day = ev.occurredAt.slice(0, 10);
    const found = await lookupIssueRepoByDay(isPr, day, numId);
    if (found.retryable) return { kind: 'retryable', reason: 'search-retryable' };
    if (!found.repo) return { kind: 'restricted', reason: 'provenance-not-found-in-day-window' };

    const sourceClass = await classifyAccountSourceAsync(found.repo, classifyCtx);
    const sourceRef = sourceRefFor(sourceClass, found.repo, auth.login);
    if (!isAccountSourceClassEligible(sourceClass, { ...policy, quarantinedRefs }, sourceRef)) {
      return { kind: 'restricted', reason: `ineligible-source-class:${sourceClass}` };
    }
    if (
      sourceClass !== 'own-personal' &&
      sourceClass !== 'org-authorized' &&
      sourceClass !== 'third-party-public'
    ) {
      return { kind: 'restricted', reason: `restricted-source-class:${sourceClass}` };
    }
    return {
      kind: 'promote',
      sourceClass,
      ...(sourceRef !== undefined && { sourceRef }),
      authorized: true,
      reason: 'verified-targeted-search-provenance',
    };
  };
}
