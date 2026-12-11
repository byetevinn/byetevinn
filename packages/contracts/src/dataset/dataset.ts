import { z } from 'zod';
import { LANGUAGES, SOURCES } from '../metrics/catalog.js';
import { DateString, UtcTimestamp } from '../periods/dates.js';
import { datasetIssues } from './invariants.js';
import { PeriodRecordSchema } from './period-record.js';
import { RecordSchema } from '../records/records.js';

export { PeriodRecordSchema, definedMetrics, type PeriodRecord } from './period-record.js';
export {
  RecordSchema,
  MAX_TIE_PERIODS,
  recordSpan,
  recordKey,
  type PublicRecord,
} from '../records/records.js';

/** Bump MAJOR on breaking changes; consumers must reject other majors. */
export const SCHEMA_VERSION = '3.1.0';
export const SCHEMA_MAJOR = 3;

/** Known scope restrictions that remain even when a coverage is `complete`. */
export const COVERAGE_LIMITS = ['default-branch-only', 'official-scope-unverified'] as const;
const CoverageLimit = z.enum(COVERAGE_LIMITS);

const CoverageSchema = z
  .object({
    source: z.enum(SOURCES),
    status: z.enum(['complete', 'partial', 'unavailable']),
    from: DateString.nullable(),
    to: DateString.nullable(),
    /** Known scope restrictions that remain even when the status is `complete`. */
    limits: z.array(CoverageLimit).default([]),
  })
  .strict()
  .refine((c) => c.from === null || c.to === null || c.from <= c.to, 'range_inverted');

/**
 * Separate timestamps with separate meanings (never reuse one for another):
 * - lastAttemptAt: the last time a sync was attempted, whatever its outcome;
 * - lastPartialSyncAt: last attempt that finished only partially (some collector/gap pending);
 * - lastFullSyncAt: last attempt in which every collector finished without gaps;
 * - lastChangeAt: last time published content actually changed;
 * - lastFullReconcileAt: last reconciliation that completed its whole scope.
 * `state` describes the LAST attempt: ok (full), partial, failed; `stale` and `never` are set by
 * the producer when there is nothing recent / nothing ever.
 */
const SyncSchema = z
  .object({
    state: z.enum(['ok', 'partial', 'stale', 'failed', 'never']),
    lastAttemptAt: UtcTimestamp.nullable(),
    lastPartialSyncAt: UtcTimestamp.nullable(),
    lastFullSyncAt: UtcTimestamp.nullable(),
    lastChangeAt: UtcTimestamp.nullable(),
    lastFullReconcileAt: UtcTimestamp.nullable(),
  })
  .strict();

const GranularityStatus = z.enum(['available', 'unavailable', 'suppressed', 'not-authorized']);

const LanguageSchema = z
  .object({
    /** `repository-bytes`: bytes of code present in the repositories. `observed-changes`: share of the
     * authored changes (adjusted modified lines). Different units: never merged or compared. */
    basis: z.enum(['repository-bytes', 'observed-changes']),
    language: z.enum(LANGUAGES),
    percent: z.number().min(0).max(100),
  })
  .strict();

export const PublicDatasetSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    generatedAt: UtcTimestamp,
    /** Version of the calculation methodology (docs/data/metrics.md) the figures follow. */
    methodologyVersion: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    /** True only for deterministic fixtures: never publishable as the maintainer's real metrics. */
    synthetic: z.boolean(),
    /** True only for local-only aggregations (e.g. own private repos): never publishable remotely. */
    localOnly: z.literal(true).optional(),
    /** Where the figures come from: public sources, authorized private aggregates, both, or fixtures. */
    dataScope: z.enum(['public-sources', 'private-aggregates', 'mixed', 'synthetic']),
    /** Explicit provenance scope: repository-owned vs account-first local-only activity. */
    activityScope: z.enum(['repo-owned', 'account-activity']).optional(),
    /** Which granularities are actually published (a missing one is unavailable, never zero). */
    granularity: z
      .object({ day: GranularityStatus, month: GranularityStatus, year: GranularityStatus })
      .strict(),
    displayTimezone: z.literal('America/Sao_Paulo'),
    sync: SyncSchema,
    coverage: z.array(CoverageSchema),
    periods: z.array(PeriodRecordSchema),
    records: z.array(RecordSchema),
    languages: z.array(LanguageSchema),
  })
  .strict()
  .superRefine((d, ctx) => {
    if (Number(d.schemaVersion.split('.')[0]) !== SCHEMA_MAJOR) {
      ctx.addIssue({
        code: 'custom',
        message: 'unsupported_schema_major',
        path: ['schemaVersion'],
      });
    }
    for (const basis of ['repository-bytes', 'observed-changes'] as const) {
      const total = d.languages.filter((l) => l.basis === basis).reduce((a, l) => a + l.percent, 0);
      if (total > 100.0001)
        ctx.addIssue({ code: 'custom', message: 'languages_exceed_100', path: ['languages'] });
    }
    if (
      d.activityScope === 'account-activity' &&
      (d.localOnly !== true || d.synthetic || d.dataScope !== 'private-aggregates')
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'account_activity_requires_local_only',
        path: ['activityScope'],
      });
    }
    try {
      for (const i of datasetIssues(d)) ctx.addIssue({ code: 'custom', ...i });
    } catch {
      // Never fail open: unparseable inputs are already invalid; a bug must reject, not publish.
      ctx.addIssue({ code: 'custom', message: 'invariant_check_failed' });
    }
  });

export type PublicDataset = z.infer<typeof PublicDatasetSchema>;
