import type { z } from 'zod';
import {
  AuthorizationFileSchema,
  accountSourceClassPolicy,
  areAllDisclosedReposOwnedByLogin,
  createRepoVisibilityLookup,
  filterDisclosedRepos,
  summarizeInventory,
} from './runtime-auth.js';
export { AuthorizationFileSchema } from './runtime-auth.js';
import {
  budgetedTransport,
  createBudget,
  createGithubClient,
  createOctokitTransport,
  type GithubClient,
  type Transport,
} from '@byetevinn/github-client';
import {
  canCollect,
  diffInventory,
  effectiveDisclosure,
  type Baseline,
  type InventoryEntry,
} from '@byetevinn/collection';
import { spDay } from '@byetevinn/metrics';
import type { StateFs } from '@byetevinn/storage';
import type { PipelineConfig } from '../../pipeline/pipeline.js';
import type { Collector, PipelineSource } from '../types.js';
import {
  accountCommitsCollector,
  accountIssuesCollector,
  accountPrsCollector,
  accountReviewsCollector,
} from './account-collectors.js';
import { commitsCollector } from './commits.js';
import { createGitFallback } from './git-fallback.js';
import { issuesCollector } from './issues.js';
import { repositoryLanguages } from './languages.js';
import { officialCollector } from './official.js';
import { publicOfficialCollector, type PublicHtmlFetcher } from './official-public.js';
import { prCollectors } from './prs.js';
import { createRepoSyncBatch } from './repo-sync-batch.js';
import {
  authFingerprint,
  loadPersistedEtagStore,
  resolveInventory,
  savePersistedEtagStore,
  skipIdleSyncCommits,
} from './runtime-cache.js';

export interface LiveOptions {
  fs: StateFs;
  env: NodeJS.ProcessEnv;
  now: () => number;
  /** Test seam: a client over a fake transport (not budget-metered). */
  client?: GithubClient;
  /** Test seam: a fake transport; it is wrapped by the shared budget like the real one. */
  transport?: Transport;
  /** Test seam: unauthenticated public calendar HTML fetcher. */
  publicOfficialFetcher?: PublicHtmlFetcher;
  base: Pick<PipelineConfig, 'mode' | 'owner' | 'methodologyVersion' | 'budget' | 'dryRun'> &
    Partial<PipelineConfig>;
}

export interface LiveReport {
  config: PipelineConfig | null;
  blocked?: string;
  inventory?: {
    total: number;
    added: number;
    inaccessible: number;
    visibilityChanged: number;
    ownerChanged: number;
  };
  suspended: number;
}

const INVENTORY = 'inventory/latest.json';

/** Builds the live configuration or explains (without secrets) why it is blocked. */
export async function buildLiveConfig(o: LiveOptions): Promise<LiveReport> {
  const envAuth = o.env['BYETEVINN_AUTHORIZATION_JSON']?.trim();
  const raw = envAuth ? envAuth : await o.fs.read('authorization.json');
  if (raw === null) return { config: null, blocked: 'authorization-file-missing', suspended: 0 };
  let auth: z.infer<typeof AuthorizationFileSchema>;
  try {
    auth = AuthorizationFileSchema.parse(JSON.parse(raw));
  } catch {
    return { config: null, blocked: 'authorization-file-invalid', suspended: 0 };
  }
  if (auth.accountActivity && auth.purpose !== 'local-only') {
    return { config: null, blocked: 'account-activity-requires-local-only', suspended: 0 };
  }
  const token = o.env['GITHUB_TOKEN'] ?? o.env['METRICS_READ_TOKEN'];
  if (!o.client && !token) return { config: null, blocked: 'token-missing', suspended: 0 };
  // One meter for everything that talks to the API with this credential: transport level, retries included.
  const budget = createBudget({ rest: o.base.budget, graphql: o.base.budget });
  const authHash = authFingerprint(auth);
  const etagStore = o.client
    ? undefined
    : await loadPersistedEtagStore(o.fs, o.base.methodologyVersion, authHash, auth.purpose, o.now);
  const client =
    o.client ??
    createGithubClient({
      transport: budgetedTransport(o.transport ?? createOctokitTransport(token), budget),
      env: { now: o.now },
      ...(etagStore && { etagStore }),
    });
  let inventory: InventoryEntry[];
  try {
    inventory = await resolveInventory(client, auth.login, auth.collect, auth.baselines);
  } catch {
    return { config: null, blocked: 'inventory-failed', suspended: 0 };
  }
  const prevRaw = await o.fs.read(INVENTORY);
  const prev = prevRaw ? (JSON.parse(prevRaw) as InventoryEntry[]) : [];
  const diff = diffInventory(prev, inventory);

  const allow = {
    collect: new Set(auth.collect),
    disclose: new Set(auth.disclose),
    includeForks: false,
  };
  const baselines = new Map<string, Baseline>(Object.entries(auth.baselines));
  const byKey = new Map(inventory.map((e) => [e.key, e]));
  const official = `official:${auth.login}`;
  const officialAcknowledged =
    allow.disclose.has(official) && auth.officialAggregate === 'acknowledged';
  const hasTestSeam = Boolean(o.transport || o.client);
  const useDirectPublicOfficial =
    auth.purpose === 'public' &&
    officialAcknowledged &&
    (!hasTestSeam || Boolean(o.publicOfficialFetcher));
  const officialSourceId = useDirectPublicOfficial ? `official-public:${auth.login}` : official;
  const repoKeys = (keys: Iterable<string>): string[] =>
    [...keys].filter((k) => k.startsWith('repo:'));
  const { disclose: rawDisclose, suspended } = effectiveDisclosure(
    { ...allow, disclose: new Set(repoKeys(allow.disclose)) },
    inventory,
    baselines,
  );
  const disclose = filterDisclosedRepos(rawDisclose, byKey, baselines, auth);
  if (officialAcknowledged) disclose.add(officialSourceId);
  const accountKey = `account:${auth.login}`;
  const accountLocalOnlyEnabled = auth.purpose === 'local-only' && auth.accountActivity;
  const accountAggregatesEnabled = auth.purpose === 'public' && auth.discloseAccountAggregates;
  const accountEnabled = accountLocalOnlyEnabled || accountAggregatesEnabled;
  if (accountEnabled && allow.disclose.has(accountKey)) disclose.add(accountKey);
  // Collection: only allowlisted, still accessible, non-fork repositories (a new source is never added automatically).
  const collect = new Set([
    ...repoKeys(allow.collect).filter((k) => {
      const e = byKey.get(k);
      return e !== undefined && !e.disabled && !e.fork && canCollect(e);
    }),
    ...(allow.collect.has(official) ? [officialSourceId] : []),
    ...(accountEnabled && allow.collect.has(accountKey) ? [accountKey] : []),
  ]);
  const who = {
    login: auth.login,
    emails: auth.emails.map((e) => e.toLowerCase()),
    excludedLogins: auth.excludedLogins,
  };
  const ctx = {
    who,
    methodologyVersion: o.base.methodologyVersion,
    nameOf: (id: string) => byKey.get(id)?.fullName,
  };
  const gitPaths = new Map(Object.entries(auth.gitPaths).filter(([id]) => collect.has(id)));
  const gitFallback = createGitFallback({ repoPath: (id) => gitPaths.get(id) });
  const batch =
    o.base.mode === 'sync' ? createRepoSyncBatch(client, ctx, repoKeys(collect)) : undefined;
  const [prs, reviews] = prCollectors(client, ctx, batch ? { batch } : {});
  const scope = (prefix: string, c: Collector): Collector => ({
    ...c,
    appliesTo: (id) => id.startsWith(prefix),
  });
  const ownDisclosedRepoFullNames = new Set(
    repoKeys(disclose)
      .map((k) => byKey.get(k)?.fullName)
      .filter((x): x is string => Boolean(x)),
  );
  const commits = commitsCollector(client, ctx, { gitFallback, branches: auth.branches });
  const syncCommits =
    o.base.mode === 'sync'
      ? skipIdleSyncCommits(commits, (id) => byKey.get(id)?.pushedAt)
      : commits;
  const accountOpts = {
    login: auth.login,
    who,
    ownDisclosedRepoFullNames,
    authorizedOrgLogins: new Set(auth.authorizedOrgs.map((o) => o.toLowerCase())),
    ...(accountAggregatesEnabled && {
      isRepoPrivate: createRepoVisibilityLookup(client, byKey, budget),
      enrichCodeStats: { methodologyVersion: o.base.methodologyVersion, maxPerRun: 15 },
    }),
  };
  const collectors: Collector[] = [
    useDirectPublicOfficial
      ? publicOfficialCollector(auth.login, o.publicOfficialFetcher)
      : officialCollector(client, auth.login),
    scope('repo:', syncCommits),
    scope('repo:', prs),
    scope('repo:', reviews),
    scope('repo:', issuesCollector(client, ctx, batch ? { batch } : {})),
    ...(collect.has(accountKey)
      ? [
          accountCommitsCollector,
          accountPrsCollector,
          accountIssuesCollector,
          accountReviewsCollector,
        ].map((fn) => scope('account:', fn(client, accountOpts)))
      : []),
  ];
  const sources: PipelineSource[] = [
    ...repoKeys(collect).map((id) => ({
      id,
      kinds: ['commits', 'prs', 'issues', 'reviews'] as const,
    })),
    ...(collect.has(officialSourceId)
      ? [{ id: officialSourceId, kinds: ['official'] as const }]
      : []),
    ...(collect.has(accountKey)
      ? [{ id: accountKey, kinds: ['commits', 'prs', 'issues', 'reviews'] as const }]
      : []),
  ];
  const today = spDay(new Date(o.now()).toISOString());
  const hasPrivateDisclosed = [...disclose].some((k) => byKey.get(k)?.private === true);
  const allDisclosedReposOwnedByMe = areAllDisclosedReposOwnedByLogin(
    collect,
    disclose,
    byKey,
    auth,
  );
  const officialPubliclyVerified = officialAcknowledged && useDirectPublicOfficial;
  const onFinish = o.base.dryRun
    ? undefined
    : async (fencedFs: StateFs) => {
        await fencedFs.writeAtomic(INVENTORY, JSON.stringify(inventory));
        if (etagStore)
          await savePersistedEtagStore(
            fencedFs,
            etagStore,
            o.base.methodologyVersion,
            authHash,
            auth.purpose,
          );
      };
  const config: PipelineConfig = {
    ...o.base,
    fs: o.fs,
    now: o.now,
    collectors,
    sources,
    authorization: { collect, disclose },
    sharedBudget: budget,
    dailyGranularity:
      auth.purpose === 'public' && (hasPrivateDisclosed || accountAggregatesEnabled)
        ? false
        : auth.dailyGranularity,
    publicOrigin:
      disclose.size > 0 &&
      !disclose.has(officialSourceId) &&
      !disclose.has(accountKey) &&
      [...disclose].every((k) => byKey.get(k)?.private === false),
    ...(accountSourceClassPolicy(auth) && {
      sourceClassPolicy: accountSourceClassPolicy(auth),
    }),
    policy: {
      minCount: 5,
      ...o.base.policy,
      ownCountsAuthorized: allDisclosedReposOwnedByMe,
      officialPubliclyVerified,
    },
    ...(o.base.mode === 'sync' && {
      overlapHours: o.base.overlapHours ?? 48,
      dailyReconcile: o.base.dailyReconcile ?? { days: 7, intervalMs: 24 * 3_600_000 },
    }),
    coverageLimits: {
      official: officialPubliclyVerified ? [] : ['official-scope-unverified'],
      commits: auth.branches.length === 0 ? ['default-branch-only'] : [],
    },
    authorized: auth.authorized,
    synthetic: false,
    allMonths: true,
    ...(auth.purpose === 'local-only' && { localOnly: true }),
    ...(accountLocalOnlyEnabled &&
      disclose.has(accountKey) && { activityScope: 'account-activity' as const }),
    concurrency: o.base.budget > 4 ? 4 : 1,
    languagesProvider: () => repositoryLanguages(client, ctx, repoKeys(disclose), today),
    telemetry: () => client.telemetry(),
    ...(onFinish && { onFinish }),
  } as PipelineConfig;
  return {
    config,
    suspended: suspended.length,
    inventory: summarizeInventory(inventory.length, diff),
  };
}
