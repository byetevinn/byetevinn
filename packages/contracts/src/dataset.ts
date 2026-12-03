import { z } from 'zod';
import { LANGUAGES, SOURCES } from './catalog.js';
import { DateString, UtcTimestamp } from './dates.js';
import { datasetIssues } from './invariants.js';
import { PeriodRecordSchema } from './period-record.js';
import { RecordSchema } from './records.js';

export { PeriodRecordSchema, definedMetrics, type PeriodRecord } from './period-record.js';
export {
  RecordSchema,
  MAX_TIE_PERIODS,
  recordSpan,
  recordKey,
  type PublicRecord,
} from './records.js';

/** Bump MAJOR on breaking changes; consumers must reject other majors. */
export const SCHEMA_VERSION = '2.1.0';
export const SCHEMA_MAJOR = 2;

const CoverageSchema = z
  .object({
    source: z.enum(SOURCES),
    status: z.enum(['complete', 'partial', 'unavailable']),
    from: DateString.nullable(),
    to: DateString.nullable(),
  })
  .strict()
  .refine((c) => c.from === null || c.to === null || c.from <= c.to, 'range_inverted');

const SyncSchema = z
  .object({
    state: z.enum(['ok', 'degraded', 'stale', 'failed', 'never']),
    lastSuccessfulSyncAt: UtcTimestamp.nullable(),
    lastChangeAt: UtcTimestamp.nullable(),
    lastReconcileAt: UtcTimestamp.nullable(),
  })
  .strict();

const LanguageSchema = z
  .object({ language: z.enum(LANGUAGES), percent: z.number().min(0).max(100) })
  .strict();

export const PublicDatasetSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    generatedAt: UtcTimestamp,
    /** Version of the calculation methodology (docs/metrics.md) the figures follow. */
    methodologyVersion: z.string().regex(/^[A-Za-z0-9._-]{1,32}$/),
    /** True only for deterministic fixtures: never publishable as the maintainer's real metrics. */
    synthetic: z.boolean(),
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
    const total = d.languages.reduce((a, l) => a + l.percent, 0);
    if (total > 100.0001)
      ctx.addIssue({ code: 'custom', message: 'languages_exceed_100', path: ['languages'] });
    try {
      for (const i of datasetIssues(d)) ctx.addIssue({ code: 'custom', ...i });
    } catch {
      // Never fail open: unparseable inputs are already invalid; a bug must reject, not publish.
      ctx.addIssue({ code: 'custom', message: 'invariant_check_failed' });
    }
  });

export type PublicDataset = z.infer<typeof PublicDatasetSchema>;
