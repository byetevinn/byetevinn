import type { PublicDataset, SourceId } from '@byetevinn/contracts';
import { blocked, revoked } from './blocked.js';
import { openStore, type Checkpoint, type Delta, type StateFs } from '@byetevinn/storage';
import type { SuppressionPolicy } from '@byetevinn/privacy';
import type { Coverage } from '@byetevinn/metrics';
import { coverageFrom } from './coverage.js';
import {
  cachedLanguages,
  LANGUAGES_TTL_MS,
  languageScope,
  type LangCacheStatus,
} from './languages-cache.js';
import type { AnchorStore } from '../publication/anchor.js';
import { approveAndStore, PublishStateError } from '../publication/publish.js';
import { backfillSource, errorCode, syncSource, type Outcome, type RunCtx } from './runner.js';
import { mergeReconcileTotals, summarizeDelta } from './runner-support.js';
import { reconcileSource, type ReconcileTotals } from './reconcile.js';
import { authFingerprint, cloneToMemory, loadDayState } from '../state/state-cache.js';
import {
  createBudget,
  type Budget,
  type Authorization,
  type Collector,
  type Gap,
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
  /** Emits every covered month since `firstDay` (used by local-only view). */
  allMonths?: boolean;
  /** Scope restrictions that remain even when coverage is complete (e.g. default branch only). */
  coverageLimits?: Partial<
    Record<SourceId, Array<'default-branch-only' | 'official-scope-unverified'>>
  >;
  languagesProvider?: () => Promise<{ items: PublicDataset['languages']; coverage: Coverage }>;
  policy?: SuppressionPolicy | undefined;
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
  blocked?: string;
}

/** The whole local flow: eligible sources -> collect -> persist + checkpoint -> affected days -> dataset -> gate. */
export async function runPipeline(cfg: PipelineConfig): Promise<RunReport> {
  if (!cfg.authorized) return revoked(cfg);
  if (cfg.collectors.length === 0) return blocked(cfg, 'no-collectors');
  if (cfg.mode === 'backfill' && !cfg.range) return blocked(cfg, 'range-required');
  const fs = cfg.dryRun ? await cloneToMemory(cfg.fs) : cfg.fs;
  let store;
  try {
    store = await openStore(fs, {
      owner: cfg.owner,
      methodologyVersion: cfg.methodologyVersion,
      now: cfg.now,
    });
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
  const ctx: RunCtx = { store, budget, now: cfg.now, methodologyVersion: cfg.methodologyVersion };
  const baseGeneration = store.manifest().generation;
  const eligible = cfg.sources.filter((s) => cfg.authorization.collect.has(s.id));
  const deltas: Delta[] = [];
  const outcomes: Array<{ collector: string; out: Outcome }> = [];
  const gaps: Gap[] = [];
  let reconcile: ReconcileTotals | undefined;
  const nowIso = new Date(cfg.now()).toISOString();
  for (const c of cfg.collectors) {
    for (const s of eligible.filter((x) => x.kinds.includes(c.kind))) {
      let out: Outcome;
      if (cfg.mode === 'backfill') out = await backfillSource(ctx, c, s.id, cfg.range!);
      else if (cfg.mode === 'reconcile') {
        const r = await reconcileSource(ctx, c, s.id, cfg.reconcileDays ?? 14);
        reconcile = mergeReconcileTotals(reconcile, r.totals);
        out = r.outcome;
      } else
        out = await syncSource(ctx, c, s.id, {
          initialDays: cfg.initialDays ?? 30,
          overlapMs: (cfg.overlapHours ?? 24) * 3_600_000,
        });
      outcomes.push({ collector: c.name, out });
      deltas.push(...out.delta);
      gaps.push(...out.gaps);
    }
  }
  const checkpoints: Checkpoint[] = [];
  for (const c of cfg.collectors) {
    for (const s of cfg.sources.filter((x) => x.kinds.includes(c.kind))) {
      for (const n of [c.name, `${c.name}:backfill`, `${c.name}:reconcile`]) {
        const cp = await store.loadCheckpoint(n, s.id);
        if (cp) checkpoints.push(cp);
      }
    }
  }
  const fingerprint = authFingerprint(cfg.authorization, cfg.authorized);
  const { state, rebuilt } = await loadDayState(
    fs,
    store,
    cfg.authorization.disclose,
    fingerprint,
    cfg.methodologyVersion,
    baseGeneration,
    deltas,
  );
  let coverage: Coverage[] = coverageFrom(
    SOURCE_KINDS,
    cfg.collectors,
    cfg.sources,
    cfg.authorization.disclose,
    checkpoints,
  ).map((c) => ({ ...c, limits: cfg.coverageLimits?.[c.source] ?? [] }));
  const dataScope: PublicDataset['dataScope'] = cfg.synthetic
    ? 'synthetic'
    : cfg.publicOrigin
      ? 'public-sources'
      : 'private-aggregates';
  let languages = cfg.languages ?? [];
  let languagesStatus: LangCacheStatus = 'not-scheduled';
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
    } else {
      languages = [];
    }
  }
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
        localOnly: cfg.localOnly === true,
      },
      dataScope,
      ...(cfg.localOnly && { localOnly: true }),
      ...(cfg.allMonths && { allMonths: true }),
      ...(cfg.localOnly && cfg.dailyGranularity && { allDays: true }),
      granularity: {
        day: !cfg.dailyGranularity
          ? 'unavailable'
          : cfg.publicOrigin || cfg.localOnly
            ? 'available'
            : 'not-authorized',
        month: 'available',
        year: 'available',
      },
      ...(cfg.sealKey !== undefined && { sealKey: cfg.sealKey }),
      bootstrap: cfg.bootstrap === true,
      anchor: cfg.anchor,
      dryRun: cfg.dryRun,
      sync: {
        outcome:
          outcomes.length === 0 ? 'none' : allClean ? 'full' : okCount > 0 ? 'partial' : 'failed',
        mode: cfg.mode,
        reconcileFull: cfg.mode === 'reconcile' && allClean,
      },
    });
    published = { change: r.change, written: r.written };
  } catch (e) {
    const code = (e as { code?: string }).code ?? 'invalid';
    // Operational/state failures and privacy gate refusals are reported distinctly.
    block = `publication-blocked:${e instanceof PublishStateError ? 'state' : 'privacy'}:${code}`;
  }
  const byCollector: RunReport['byCollector'] = {};
  for (const { collector, out } of outcomes) {
    const b = (byCollector[collector] ??= { complete: 0, partial: 0, failed: 0 });
    b[out.status]++;
  }
  const codes = [
    ...new Set([
      ...outcomes.flatMap((o) => (o.out.code ? [o.out.code] : [])),
      ...(languagesFailed ? [languagesStatus] : []),
    ]),
  ];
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
    ...(block && { blocked: block }),
  };
}
