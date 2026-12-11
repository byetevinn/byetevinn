import { GithubError, type GithubClient } from '@byetevinn/github-client';
import {
  effectiveDisclosure,
  type Baseline,
  type InventoryEntry,
  type NormalizedEvent,
} from '@byetevinn/collection';
import type { StateFs } from '@byetevinn/storage';
import type { Budget, Collector } from '../collectors/types.js';
import { isAccountSourceClassEligible } from '../collectors/github/account-classify.js';
import {
  accountCommitsCollector,
  accountIssuesCollector,
  accountPrsCollector,
  accountReviewsCollector,
} from '../collectors/github/account-collectors.js';
import {
  accountSourceClassPolicy,
  createRepoVisibilityLookup,
  filterDisclosedRepos,
  type AuthorizationFile,
} from '../collectors/github/runtime-auth.js';
import { authFingerprint, resolveInventory } from '../collectors/github/runtime-cache.js';
import { readSourceQuarantine } from '../state/source-policy.js';
import {
  hashPolicyContext,
  type ProvenanceProbe,
  type ProvenanceProbeResult,
} from './reclassify-legacy.js';

const MAX_PAGES_PER_DAY = 20;

export interface ProbeSetupOptions {
  auth: AuthorizationFile;
  client: GithubClient;
  fs: StateFs;
  budget: Budget;
  methodologyVersion?: string;
}

export interface EffectiveProbeContext {
  authorized: boolean;
  denyReason?: string;
  policyHash: string;
  probe: ProvenanceProbe;
}

function isSupportedKind(kind: NormalizedEvent['kind']): boolean {
  return (
    kind === 'commit.authored' ||
    kind === 'pr.created' ||
    kind === 'pr.merged.authored' ||
    kind === 'pr.closed-unmerged.authored' ||
    kind === 'issue.created' ||
    kind === 'issue.closed.authored' ||
    kind === 'review.submitted'
  );
}

/**
 * Resolves effective disclosure, live inventory, and persisted quarantine using the same
 * trusted boundary rules as `buildLiveConfig` (never trusts raw `auth.disclose` or stale
 * `inventory/latest.json`).
 */
export async function resolveEffectiveProbeContext(
  opts: ProbeSetupOptions,
): Promise<EffectiveProbeContext> {
  const { auth, client, fs, budget, methodologyVersion = 'm1' } = opts;
  const accountKey = `account:${auth.login}`;
  const quarantinedRefs = await readSourceQuarantine(fs);
  const policy = accountSourceClassPolicy(auth);

  if (
    !auth.authorized ||
    !policy ||
    !auth.collect.includes(accountKey) ||
    !auth.disclose.includes(accountKey)
  ) {
    const denyReason = !auth.authorized
      ? 'not-authorized'
      : !policy
        ? 'account-aggregates-not-authorized'
        : 'account-not-in-allowlist';
    return {
      authorized: false,
      denyReason,
      policyHash: hashPolicyContext({
        authHash: authFingerprint(auth),
        quarantinedRefs,
        methodologyVersion,
        denyReason,
      }),
      probe: async () => ({ kind: 'restricted', reason: denyReason }),
    };
  }

  const inventory: InventoryEntry[] = await resolveInventory(
    client,
    auth.login,
    auth.collect,
    auth.baselines,
  );
  const byKey = new Map(inventory.map((e) => [e.key, e]));
  const baselines = new Map<string, Baseline>(Object.entries(auth.baselines));
  const repoKeys = [...new Set(auth.disclose.filter((k) => k.startsWith('repo:')))];
  const { disclose: rawDisclose } = effectiveDisclosure(
    {
      collect: new Set(auth.collect),
      disclose: new Set(repoKeys),
      includeForks: false,
    },
    inventory,
    baselines,
  );
  const effectiveRepos = filterDisclosedRepos(rawDisclose, byKey, baselines, auth);
  const ownDisclosedRepoFullNames = new Set(
    [...effectiveRepos].map((k) => byKey.get(k)?.fullName).filter((x): x is string => Boolean(x)),
  );
  const policyHash = hashPolicyContext({
    authHash: authFingerprint(auth),
    effectiveRepos: [...effectiveRepos].sort(),
    quarantinedRefs,
    methodologyVersion,
  });

  const who = {
    login: auth.login,
    emails: auth.emails.map((e) => e.toLowerCase()),
    excludedLogins: auth.excludedLogins,
  };
  const accountOpts = {
    login: auth.login,
    who,
    ownDisclosedRepoFullNames,
    authorizedOrgLogins: new Set(auth.authorizedOrgs.map((o) => o.toLowerCase())),
    isRepoPrivate: createRepoVisibilityLookup(client, byKey, budget),
    includeOwnDisclosed: true,
  };
  const collectors: Record<string, Collector> = {
    commits: accountCommitsCollector(client, accountOpts),
    prs: accountPrsCollector(client, accountOpts),
    issues: accountIssuesCollector(client, accountOpts),
    reviews: accountReviewsCollector(client, accountOpts),
  };

  const dayCache = new Map<string, { byId: Map<string, NormalizedEvent>; retryable: boolean }>();

  async function collectDayWindow(
    collector: Collector,
    day: string,
  ): Promise<{ byId: Map<string, NormalizedEvent>; retryable: boolean }> {
    const cacheKey = `${collector.name}:${day}`;
    const cached = dayCache.get(cacheKey);
    if (cached) return cached;

    const byId = new Map<string, NormalizedEvent>();
    let cursor: string | null = null;
    let retryable = false;
    const window = { from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z` };

    for (let page = 0; page < MAX_PAGES_PER_DAY; page++) {
      if (budget.remaining() <= 1) {
        retryable = true;
        break;
      }
      try {
        const res = await collector.collect({
          sourceId: accountKey,
          window,
          cursor,
          budget,
        });
        for (const item of res.events) byId.set(item.id, item);
        if (res.pausedByBudget || res.gaps.length > 0) {
          retryable = true;
          break;
        }
        cursor = res.cursor;
        if (cursor === null) break;
      } catch (e) {
        if (
          e instanceof GithubError &&
          (e.status === 403 || e.status === 429 || (e.status !== null && e.status >= 500))
        ) {
          retryable = true;
          break;
        }
        retryable = true;
        break;
      }
    }

    const out = { byId, retryable };
    if (!retryable) dayCache.set(cacheKey, out);
    return out;
  }

  const probe: ProvenanceProbe = async (ev: NormalizedEvent): Promise<ProvenanceProbeResult> => {
    if (!isSupportedKind(ev.kind)) {
      return { kind: 'restricted', reason: 'no-account-collector-for-kind' };
    }
    if (budget.remaining() <= 1) return { kind: 'retryable', reason: 'budget-exhausted' };

    const collector =
      ev.kind === 'commit.authored'
        ? collectors['commits']!
        : ev.kind.startsWith('pr.')
          ? collectors['prs']!
          : ev.kind.startsWith('issue.')
            ? collectors['issues']!
            : collectors['reviews']!;

    const day = ev.occurredAt.slice(0, 10);
    const { byId, retryable } = await collectDayWindow(collector, day);
    const matched = byId.get(ev.id);
    if (!matched) {
      return retryable
        ? { kind: 'retryable', reason: 'collector-incomplete-or-budget' }
        : { kind: 'restricted', reason: 'provenance-not-found-in-window' };
    }
    if (
      !isAccountSourceClassEligible(
        matched.sourceClass,
        { ...policy, quarantinedRefs },
        matched.sourceRef,
      )
    ) {
      return {
        kind: 'restricted',
        reason: `ineligible-or-quarantined:${matched.sourceClass ?? 'none'}`,
      };
    }
    if (
      matched.sourceClass !== 'own-personal' &&
      matched.sourceClass !== 'org-authorized' &&
      matched.sourceClass !== 'third-party-public'
    ) {
      return { kind: 'restricted', reason: `restricted-source-class:${matched.sourceClass}` };
    }
    return {
      kind: 'promote',
      sourceClass: matched.sourceClass,
      ...(matched.sourceRef !== undefined && { sourceRef: matched.sourceRef }),
      authorized: true,
      reason: 'verified-collector-provenance',
    };
  };

  return { authorized: true, policyHash, probe };
}
