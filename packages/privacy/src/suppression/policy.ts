import { z } from 'zod';
import type { MetricId } from '@byetevinn/contracts';
import { PrivacyError } from '../validation/errors.js';

export const PolicySchema = z
  .object({
    /** Non-zero counts below this are hidden. Min 2: a threshold of 1 hides nothing. */
    minCount: z.number().int().min(2).max(1000),
    /**
     * True ONLY when every disclosed source is public: small counts and overlapping windows are then
     * not sensitive (the commits are public). Never inferred by the gate; the producer must prove it.
     */
    publicOrigin: z.boolean().default(false),
    /**
     * True ONLY when the trusted boundary proves all disclosed event-count sources are the author's
     * own repositories with explicit consent (never `account:*` or unauthorized orgs/third-party).
     * Exempts own activity counts (never code-volume/lines) from minCount, hold and overlap propagation.
     */
    ownCountsAuthorized: z.boolean().default(false),
    /**
     * True ONLY when `official:<login>` is acknowledged and verified equivalent to the public
     * calendar; exempts `officialContributions` and `avgContributionsPerDay` from private minCount.
     */
    officialPubliclyVerified: z.boolean().default(false),
    /** True ONLY for non-publishable local-only aggregations (fail-closed without allowLocalOnly). */
    localOnly: z.boolean().default(false),
    /** True ONLY for account-first local-only aggregations (forbids publicOrigin). */
    accountActivity: z.boolean().default(false),
    minLanguagePercent: z.number().min(0.5).max(50).default(1),
  })
  .strict();

export type SuppressionPolicy = z.input<typeof PolicySchema>;
export type ResolvedPolicy = z.output<typeof PolicySchema>;

export const DEFAULT_POLICY: ResolvedPolicy = {
  minCount: 5,
  minLanguagePercent: 1,
  publicOrigin: false,
  ownCountsAuthorized: false,
  officialPubliclyVerified: false,
  localOnly: false,
  accountActivity: false,
};

export interface DisclosedPeriodEntry {
  key: string;
  start: string;
  end: string;
  metrics: readonly MetricId[];
}

export interface DisclosedHistory {
  /**
   * True only when the caller guarantees an unbroken, verified record of all prior disclosures
   * since first publication (including pending/maybe pushes). When false or omitted while
   * `previous` is not `'first-publication'`, suppressed children cannot be proven never-disclosed.
   */
  complete: boolean;
  periods: readonly DisclosedPeriodEntry[];
  records?: readonly string[];
}

export interface SuppressionEvidence {
  /** Distinct contributing events per cell/record (`periodKey|metricId` or `recordKey`). */
  contributors?: ReadonlyMap<string, number>;
  /** Distinct added/changed/removed events vs previous snapshot (`periodKey|metricId` or `recordKey`). */
  deltaEvents?: ReadonlyMap<string, number>;
  /** Accumulated prior disclosures across all snapshots (for anti-differencing). */
  disclosedHistory?: DisclosedHistory;
}

export const CODE_VOLUME_METRICS: ReadonlySet<MetricId> = new Set([
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
]);

const OWN_COUNT_METRICS: ReadonlySet<MetricId> = new Set([
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'prsMergedByMe',
  'prsClosedUnmerged',
  'issuesCreated',
  'issuesClosedAuthored',
  'issuesClosedByMe',
  'reviewsSubmitted',
  'avgPrsPerWeek',
  'mergeRate',
]);

const OFFICIAL_METRICS: ReadonlySet<MetricId> = new Set([
  'officialContributions',
  'avgContributionsPerDay',
]);

/**
 * Per-metric/per-origin exemption from small-count (`minCount`), small-change hold, and overlap
 * propagation. Code-volume (`lines*`, `*Volume`, `netGrowth`) stays protected on non-public datasets.
 */
export function isExemptFromSmallCountSuppression(id: MetricId, policy: ResolvedPolicy): boolean {
  if (policy.publicOrigin || policy.localOnly) return true;
  if (policy.ownCountsAuthorized && OWN_COUNT_METRICS.has(id)) return true;
  if (policy.officialPubliclyVerified && OFFICIAL_METRICS.has(id)) return true;
  return false;
}

export function validatePolicy(input: unknown): ResolvedPolicy {
  const parsed = PolicySchema.safeParse(input);
  if (!parsed.success) throw new PrivacyError('POLICY_INVALID');
  return parsed.data;
}
