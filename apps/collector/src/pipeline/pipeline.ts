import type { PublicDataset, SourceId } from '@byetevinn/contracts';
import type { Telemetry } from '@byetevinn/github-client';
import { blocked, revoked } from './blocked.js';
import { openStore, type StateFs } from '@byetevinn/storage';
import type { SuppressionPolicy } from '@byetevinn/privacy';
import type { Coverage } from '@byetevinn/metrics';
import { buildPipelineCoverage, verifyOfficialCoverage } from './coverage.js';
import {
  cachedLanguages,
  LANGUAGES_TTL_MS,
  languageScope,
  type LangCacheStatus,
} from './languages-cache.js';
import type { AnchorStore } from '../publication/anchor.js';
import { approveAndStore, PublishStateError } from '../publication/publish.js';
import { collectSources, loadCheckpoints } from './collect-sources.js';
import { errorCode, type RunCtx } from './runner.js';
import { serializeStoreCommits, summarizeDelta, summarizeOutcomes } from './runner-support.js';
import type { ReconcileTotals } from './reconcile.js';
import { cloneToMemory, loadPipelineDayState } from '../state/state-cache.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import {
  createBudget,
  type Budget,
  type Authorization,
  type Collector,
  type PipelineSource,
} from '../collectors/types.js';

export type Mode = 'sync' | 'backfill' | 'reconcile';
export const SOURCE_KINDS: readonly SourceId[] = [
  'official',
  'commits',
  'prs',
  'issues',
  'reviews',
  'languages',
];

export interface PipelineConfig {
  mode: Mode;
  fs: StateFs;
  now: () => number;
  owner: string;
  methodologyVersion: string;
  collectors: readonly Collector[];
  sources: readonly PipelineSource[];
  authorization: Authorization;
  /** Maintainer authorization for aggregated disclosure (fail-closed at the privacy gate). */
  authorized: boolean;
  synthetic: boolean;
  budget: number;
  /** One meter shared by every collector and API-consuming helper of the credential (built by the live runtime). */
  sharedBudget?: Budget;
  dryRun: boolean;
  /** Trusted-boundary key sealing the approved snapshot (>= 32 chars). Never logged or persisted. */
  sealKey?: string;
  /** Maintainer-authorized first publication (see publish.ts); synthetic/fixture runs set it. */
  bootstrap?: boolean;
  anchor?: AnchorStore;
  range?: { from: string; to: string };
  reconcileDays?: number;
  initialDays?: number;
  overlapHours?: number;
  languages?: PublicDataset['languages'];
  /** Repository-language distribution and its coverage (category 1; never mixed with change languages). */
  /** Repository languages change slowly: refreshed at most this often (default 6 h), independent of syncs. */
  languagesTtlMs?: number;
  /** Daily cells requested by the maintainer; published only when every disclosed source is public. */
  dailyGranularity?: boolean;
  /** Proven by the producer: every disclosed source is public (no private aggregates, no official calendar). */
  publicOrigin?: boolean;
  /** Local-only aggregation (e.g. own private repos): never publishable remotely. */
  localOnly?: boolean;
  /** Account-first local-only provenance scope (never publishable remotely). */
  activityScope?: PublicDataset['activityScope'];
  /** Fail-closed eligibility policy for `account:*` events in `public` aggregated mode. */
  sourceClassPolicy?: SourceClassPolicy;
  /** Emits every covered month since `firstDay` (used by local-only view). */
  allMonths?: boolean;
  /** Scope restrictions that remain even when coverage is complete (e.g. default branch only). */
  coverageLimits?: Partial<
    Record<SourceId, Array<'default-branch-only' | 'official-scope-unverified'>>
  >;
  languagesProvider?: () => Promise<{ items: PublicDataset['languages']; coverage: Coverage }>;
  /** Verifies point-by-point equivalence of `official` day counts against the unauthenticated public calendar. */
  verifyOfficialPublic?: (
    days: ReadonlyMap<string, number>,
    cov: Coverage,
  ) => Promise<{ verified: boolean }>;
  policy?: SuppressionPolicy | undefined;
  /** Max concurrent source workers during collection (default 1). */
  concurrency?: number;
  /** Optional API telemetry provider attached to RunReport. */
  telemetry?: () => Telemetry;
  /** Optional cleanup/flush hook invoked after collection and publication under the held state lock. */
  onFinish?: (fs: StateFs) => Promise<void> | void;
}

export interface PipelinePhases {
  collectorsMs: number;
  stateLoadMs: number;
  languagesMs: number;
  publishMs: number;
}

export interface RunReport {
  mode: Mode;
  dryRun: boolean;
  /** 0 complete, 2 partial, 3 blocked, 1 error. */
  exitCode: 0 | 1 | 2 | 3;
  requests: number;
  changes: { added: number; updated: number; removed: number };
  byCollector: Record<string, { complete: number; partial: number; failed: number }>;
  codes: string[];
  gaps: number;
  coverage: Array<{ source: SourceId; status: string }>;
  publish?: { change: string; written: boolean };
  stateRebuilt?: boolean;
  reconcile?: ReconcileTotals;
  languagesStatus?: LangCacheStatus;
  phases?: PipelinePhases;
  telemetry?: Telemetry;
  blocked?: string;
}

/** The whole local flow: eligible sources -> collect -> persist + checkpoint -> affected days -> dataset -> gate. */
export async function runPipeline(cfg: PipelineConfig): Promise<RunReport> {
  if (!cfg.authorized) return revoked(cfg);
  if (cfg.collectors.length === 0) return blocked(cfg, 'no-collectors');
  if (cfg.mode === 'backfill' && !cfg.range) return blocked(cfg, 'range-required');
  const fs = cfg.dryRun ? await cloneToMemory(cfg.fs) : cfg.fs;
  const { owner, methodologyVersion, now } = cfg;
  let store;
  try {
    store = await openStore(fs, { owner, methodologyVersion, now });
  } catch (e) {
    return blocked(cfg, `state-${errorCode(e)}`);
  }
  try {
    return await execute(cfg, store.fs, store);
  } finally {
    await store.close();
  }
}

async function execute(
  cfg: PipelineConfig,
  fs: StateFs,
  store: Awaited<ReturnType<typeof openStore>>,
): Promise<RunReport> {
  const budget = cfg.sharedBudget ?? createBudget(cfg.budget);
  const concurrency = Math.max(1, Math.floor(cfg.concurrency ?? 1));
  const safeStore = concurrency > 1 ? serializeStoreCommits(store) : store;
  const { now, methodologyVersion } = cfg;
  const ctx: RunCtx = { store: safeStore, budget, now, methodologyVersion };
  const baseGeneration = store.manifest().generation;
  const eligible = cfg.sources.filter((s) => cfg.authorization.collect.has(s.id));
  const nowIso = new Date(cfg.now()).toISOString();
  const tCollectors = performance.now();
  const { outcomes, deltas, gaps, reconcile } = await collectSources(ctx, {
    mode: cfg.mode,
    collectors: cfg.collectors,
    eligible,
    concurrency,
    range: cfg.range,
    reconcileDays: cfg.reconcileDays,
    initialDays: cfg.initialDays,
    overlapHours: cfg.overlapHours,
    fs,
    sourceClassPolicy: cfg.sourceClassPolicy,
  });
  const collectorsMs = Math.round(performance.now() - tCollectors);
  const checkpoints = await loadCheckpoints(store, cfg.collectors, cfg.sources);
  const tState = performance.now();
  const stateRes = await loadPipelineDayState(fs, store, cfg, baseGeneration, deltas);
  const { state, rebuilt, fingerprint, pendingAccountProvenance } = stateRes;
  const stateLoadMs = Math.round(performance.now() - tState);
  let coverage: Coverage[] = buildPipelineCoverage(
    SOURCE_KINDS,
    cfg.collectors,
    cfg.sources,
    cfg.authorization.disclose,
    checkpoints,
    pendingAccountProvenance,
    cfg.coverageLimits,
  );
  const dataScope: PublicDataset['dataScope'] = cfg.synthetic
    ? 'synthetic'
    : cfg.publicOrigin
      ? 'public-sources'
      : 'private-aggregates';
  let languages = cfg.languages ?? [];
  let languagesStatus: LangCacheStatus = 'not-scheduled';
  const tLang = performance.now();
  if (cfg.languagesProvider) {
    const l = await cachedLanguages(fs, cfg.languagesProvider, {
      now: cfg.now(),
      ttl: cfg.languagesTtlMs ?? LANGUAGES_TTL_MS,
      authFingerprint: fingerprint,
      methodologyVersion: cfg.methodologyVersion,
      scope: languageScope(cfg.owner, dataScope, cfg.sources, cfg.authorization.disclose),
    });
    languagesStatus = l.status;
    if (l.value) {
      languages = l.value.items;
      coverage = coverage.map((c) => (c.source === 'languages' ? l.value!.coverage : c));
    } else languages = [];
  }
  const languagesMs = Math.round(performance.now() - tLang);
  const languagesFailed =
    languagesStatus === 'refresh-failed' || languagesStatus === 'invalidated-refresh-failed';
  const hasPartialCoverage = coverage.some((c) => c.status === 'partial');
  const okCount = outcomes.filter((o) => o.out.status === 'complete').length;
  const allClean =
    outcomes.length > 0 &&
    outcomes.every((o) => o.out.status === 'complete') &&
    gaps.length === 0 &&
    !hasPartialCoverage &&
    !languagesFailed;
  let published: { change: string; written: boolean } | undefined;
  let block: string | undefined;
  const ov = await verifyOfficialCoverage(coverage, state, cfg.verifyOfficialPublic);
  coverage = ov.coverage;
  const officialPubliclyVerified = Boolean(cfg.policy?.officialPubliclyVerified) || ov.verified;
  const outcome =
    outcomes.length === 0 ? 'none' : allClean ? 'full' : okCount > 0 ? 'partial' : 'failed';
  const dayGran: PublicDataset['granularity']['day'] = !cfg.dailyGranularity
    ? 'unavailable'
    : cfg.publicOrigin || cfg.localOnly
      ? 'available'
      : 'not-authorized';
  const tPub = performance.now();
  try {
    const r = await approveAndStore({
      fs,
      state,
      coverage,
      nowIso,
      owner: cfg.owner,
      methodologyVersion: cfg.methodologyVersion,
      fingerprint,
      authorized: cfg.authorized,
      synthetic: cfg.synthetic,
      languages,
      policy: {
        minCount: 5,
        ...cfg.policy,
        publicOrigin: cfg.publicOrigin === true,
        officialPubliclyVerified,
        localOnly: cfg.localOnly === true,
        ...(cfg.activityScope === 'account-activity' && { accountActivity: true }),
      },
      dataScope,
      ...(cfg.activityScope && { activityScope: cfg.activityScope }),
      ...(cfg.localOnly && { localOnly: true }),
      ...(cfg.allMonths && { allMonths: true }),
      ...(cfg.localOnly && cfg.dailyGranularity && { allDays: true }),
      granularity: { day: dayGran, month: 'available', year: 'available' },
      ...(cfg.sealKey !== undefined && { sealKey: cfg.sealKey }),
      bootstrap: cfg.bootstrap === true,
      anchor: cfg.anchor,
      codeEvents: stateRes.codeEvents,
      dryRun: cfg.dryRun,
      sync: { outcome, mode: cfg.mode, reconcileFull: cfg.mode === 'reconcile' && allClean },
    });
    published = { change: r.change, written: r.written };
  } catch (e) {
    const code = (e as { code?: string }).code ?? 'invalid';
    // Operational/state failures and privacy gate refusals are reported distinctly.
    block = `publication-blocked:${e instanceof PublishStateError ? 'state' : 'privacy'}:${code}`;
  }
  const publishMs = Math.round(performance.now() - tPub);
  if (cfg.onFinish) await cfg.onFinish(fs);
  const { byCollector, codes } = summarizeOutcomes(
    outcomes,
    languagesFailed ? [languagesStatus] : [],
  );
  const incomplete = !allClean || hasPartialCoverage || languagesFailed;
  return {
    mode: cfg.mode,
    dryRun: cfg.dryRun,
    exitCode: block ? 3 : incomplete ? 2 : 0,
    requests: budget.spent().rest + budget.spent().graphql,
    changes: summarizeDelta(deltas),
    byCollector,
    codes,
    gaps: gaps.length,
    coverage: coverage.map((c) => ({ source: c.source, status: c.status })),
    ...(published && { publish: published }),
    stateRebuilt: rebuilt,
    ...(reconcile && { reconcile }),
    ...(cfg.languagesProvider && { languagesStatus }),
    phases: { collectorsMs, stateLoadMs, languagesMs, publishMs },
    ...(cfg.telemetry && { telemetry: cfg.telemetry() }),
    ...(block && { blocked: block }),
  };
}
