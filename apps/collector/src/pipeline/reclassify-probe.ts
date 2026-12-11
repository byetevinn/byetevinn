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

const MAX_PAGES_PER_STEP = 20;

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

function sameNormalizedInstant(a: string, b: string): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) && ta === tb;
}

/**
 * Resolves effective disclosure, live inventory, and persisted quarantine using the same
 * trusted boundary rules as `buildLiveConfig` (never trusts raw `auth.disclose`, stale
 * `inventory/latest.json`, or corrupt quarantine files).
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

  interface DayWindowState {
    byId: Map<string, NormalizedEvent>;
    cursor: string | null;
    complete: boolean;
  }
  const dayCache = new Map<string, DayWindowState>();

  async function collectDayWindow(collector: Collector, day: string): Promise<DayWindowState> {
    const cacheKey = `${collector.name}:${day}`;
    const state: DayWindowState = dayCache.get(cacheKey) ?? {
      byId: new Map<string, NormalizedEvent>(),
      cursor: null,
      complete: false,
    };
    dayCache.set(cacheKey, state);
    if (state.complete) return state;

    const window = { from: `${day}T00:00:00Z`, to: `${day}T23:59:59Z` };
    for (let page = 0; page < MAX_PAGES_PER_STEP; page++) {
      if (budget.remaining() <= 1) return state;
      try {
        const res = await collector.collect({
          sourceId: accountKey,
          window,
          cursor: state.cursor,
          budget,
        });
        for (const item of res.events) state.byId.set(item.id, item);
        state.cursor = res.cursor;
        if (res.pausedByBudget || res.gaps.length > 0) return state;
        if (state.cursor === null) {
          state.complete = true;
          return state;
        }
      } catch (e) {
        if (
          e instanceof GithubError &&
          (e.status === 403 || e.status === 429 || (e.status !== null && e.status >= 500))
        ) {
          return state;
        }
        return state;
      }
    }
    // Reached per-step page cap with non-null cursor: remains incomplete/resumable (never complete).
    return state;
  }

  const probe: ProvenanceProbe = async (ev: NormalizedEvent): Promise<ProvenanceProbeResult> => {
    if (ev.sourceRef && quarantinedRefs.includes(ev.sourceRef)) {
      return { kind: 'restricted', reason: 'quarantined-source-ref' };
    }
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
    const state = await collectDayWindow(collector, day);
    const matched = state.byId.get(ev.id);
    if (!matched) {
      if (!state.complete) {
        return { kind: 'retryable', reason: 'collector-incomplete-or-budget' };
      }
      return {
        kind: 'retryable',
        reason:
          ev.kind === 'review.submitted'
            ? 'review-updated-window-inconclusive'
            : 'provenance-absent-in-search-window',
      };
    }

    if (
      matched.id !== ev.id ||
      matched.kind !== ev.kind ||
      matched.sourceId !== ev.sourceId ||
      !sameNormalizedInstant(matched.occurredAt, ev.occurredAt)
    ) {
      return { kind: 'retryable', reason: 'provenance-identity-or-time-mismatch' };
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
