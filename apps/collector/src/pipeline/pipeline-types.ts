import type { PublicDataset, SourceId } from '@byetevinn/contracts';
import type { Telemetry } from '@byetevinn/github-client';
import type { StateFs } from '@byetevinn/storage';
import type { SuppressionPolicy } from '@byetevinn/privacy';
import type { Coverage } from '@byetevinn/metrics';
import type { LangCacheStatus } from './languages-cache.js';
import type { AnchorStore } from '../publication/anchor.js';
import type { ReconcileTotals } from './reconcile.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import type { Budget, Authorization, Collector, PipelineSource } from '../collectors/types.js';

export type Mode = 'sync' | 'backfill' | 'reconcile';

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
  /** Automatic periodic reconciliation during `sync` mode (e.g. 7d every 24h). */
  dailyReconcile?: { days?: number; intervalMs?: number };
  languages?: PublicDataset['languages'];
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
