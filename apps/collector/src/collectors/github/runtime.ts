import { z } from 'zod';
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
import { prCollectors } from './prs.js';
import { createRepoSyncBatch } from './repo-sync-batch.js';
import {
  authFingerprint,
  loadPersistedEtagStore,
  resolveInventory,
  savePersistedEtagStore,
  skipIdleSyncCommits,
} from './runtime-cache.js';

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
    /** Purpose isolation: `public` never discloses private repos; `local-only` is non-publishable. */
    purpose: z.enum(['public', 'local-only']).default('public'),
    /** Account-first Search coverage (commits/PRs/issues/reviews across accessible org/private repos); strictly local-only. */
    accountActivity: z.boolean().default(false),
  })
  .strict();

export interface LiveOptions {
  fs: StateFs;
  env: NodeJS.ProcessEnv;
  now: () => number;
  /** Test seam: a client over a fake transport (not budget-metered). */
  client?: GithubClient;
  /** Test seam: a fake transport; it is wrapped by the shared budget like the real one. */
  transport?: Transport;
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
  const repoKeys = (keys: Iterable<string>): string[] =>
    [...keys].filter((k) => k.startsWith('repo:'));
  const { disclose: rawDisclose, suspended } = effectiveDisclosure(
    { ...allow, disclose: new Set(repoKeys(allow.disclose)) },
    inventory,
    baselines,
  );
  // Purpose isolation: `public` only discloses public repos; `local-only` only discloses own repos.
  const disclose = new Set(
    [...rawDisclose].filter((k) => {
      const e = byKey.get(k);
      if (!e) return false;
      if (auth.purpose === 'public')
        return e.private === false && baselines.get(k)?.private === false;
      return e.ownerLogin === auth.login;
    }),
  );
  if (allow.disclose.has(official) && auth.officialAggregate === 'acknowledged')
    disclose.add(official);
  const accountKey = `account:${auth.login}`;
  const accountEnabled = auth.purpose === 'local-only' && auth.accountActivity;
  if (accountEnabled && allow.disclose.has(accountKey)) disclose.add(accountKey);
  // Collection: only allowlisted, still accessible, non-fork repositories (a new source is never added automatically).
  const collect = new Set([
    ...repoKeys(allow.collect).filter((k) => {
      const e = byKey.get(k);
      return e !== undefined && !e.disabled && !e.fork && canCollect(e);
    }),
    ...(allow.collect.has(official) ? [official] : []),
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
  const baseCommits = commitsCollector(client, ctx, { gitFallback, branches: auth.branches });
  const commits =
    o.base.mode === 'sync'
      ? skipIdleSyncCommits(baseCommits, (id) => byKey.get(id)?.pushedAt)
      : baseCommits;
  const collectors: Collector[] = [
    officialCollector(client, auth.login),
    scope('repo:', commits),
    scope('repo:', prs),
    scope('repo:', reviews),
    scope('repo:', issuesCollector(client, ctx, batch ? { batch } : {})),
    ...(collect.has(accountKey)
      ? [
          scope('account:', accountCommitsCollector(client, { login: auth.login, who })),
          scope(
            'account:',
            accountPrsCollector(client, { login: auth.login, who, ownDisclosedRepoFullNames }),
          ),
          scope(
            'account:',
            accountIssuesCollector(client, { login: auth.login, who, ownDisclosedRepoFullNames }),
          ),
          scope(
            'account:',
            accountReviewsCollector(client, { login: auth.login, who, ownDisclosedRepoFullNames }),
          ),
        ]
      : []),
  ];
  const sources: PipelineSource[] = [
    ...repoKeys(collect).map((id) => ({
      id,
      kinds: ['commits', 'prs', 'issues', 'reviews'] as const,
    })),
    ...(collect.has(official) ? [{ id: official, kinds: ['official'] as const }] : []),
    ...(collect.has(accountKey)
      ? [{ id: accountKey, kinds: ['commits', 'prs', 'issues', 'reviews'] as const }]
      : []),
  ];
  const today = spDay(new Date(o.now()).toISOString());
  const config: PipelineConfig = {
    ...o.base,
    fs: o.fs,
    now: o.now,
    collectors,
    sources,
    authorization: { collect, disclose },
    sharedBudget: budget,
    dailyGranularity: auth.dailyGranularity,
    // Public only when every disclosed repository is public and the (possibly private-including)
    // official calendar is not disclosed.
    publicOrigin:
      disclose.size > 0 &&
      !disclose.has(official) &&
      [...disclose].every((k) => byKey.get(k)?.private === false),
    coverageLimits: {
      official: ['official-scope-unverified'],
      commits: auth.branches.length === 0 ? ['default-branch-only'] : [],
    },
    authorized: auth.authorized,
    synthetic: false,
    ...(auth.purpose === 'local-only' && { localOnly: true, allMonths: true }),
    ...(disclose.has(accountKey) && { activityScope: 'account-activity' as const }),
    concurrency: o.base.budget > 4 ? 4 : 1,
    languagesProvider: () => repositoryLanguages(client, ctx, repoKeys(disclose), today),
    telemetry: () => client.telemetry(),
    ...(!o.base.dryRun && {
      onFinish: async (fencedFs) => {
        await fencedFs.writeAtomic(INVENTORY, JSON.stringify(inventory));
        if (etagStore) {
          await savePersistedEtagStore(
            fencedFs,
            etagStore,
            o.base.methodologyVersion,
            authHash,
            auth.purpose,
          );
        }
      },
    }),
  } as PipelineConfig;
  return {
    config,
    suspended: suspended.length,
    inventory: {
      total: inventory.length,
      added: diff.added.length,
      inaccessible: diff.inaccessible.length,
      visibilityChanged: diff.visibilityChanged.length,
      ownerChanged: diff.ownerChanged.length,
    },
  };
}
