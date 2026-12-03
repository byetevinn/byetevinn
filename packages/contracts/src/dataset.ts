import { z } from 'zod';
import {
  isValidValue,
  LANGUAGES,
  METRICS,
  METRIC_IDS,
  RECORDABLE,
  SOURCES,
  type MetricId,
} from './catalog.js';
import { DateString, MonthString, UtcTimestamp } from './dates.js';
import { MetricValueSchema } from './metric-value.js';
import { PeriodSchema } from './period.js';

/** Bump MAJOR on breaking changes; consumers must reject other majors. */
export const SCHEMA_VERSION = '1.0.0';
export const SCHEMA_MAJOR = 1;

const metricsShape = Object.fromEntries(
  METRIC_IDS.map((id) => [id, MetricValueSchema.optional()]),
) as Record<MetricId, z.ZodOptional<typeof MetricValueSchema>>;

/** Strict: only catalog metrics, no extra keys. */
const MetricsSchema = z.object(metricsShape).strict();

const PeriodRecordSchema = z
  .object({
    period: PeriodSchema,
    /** Completeness of the period itself. */
    state: z.enum(['complete', 'partial', 'future']),
    metrics: MetricsSchema,
  })
  .strict()
  .superRefine((rec, ctx) => {
    for (const [id, v] of Object.entries(rec.metrics) as Array<
      [MetricId, z.infer<typeof MetricValueSchema>]
    >) {
      if (v.value !== null && !isValidValue(METRICS[id], v.value)) {
        ctx.addIssue({ code: 'custom', message: 'value_out_of_range', path: ['metrics', id] });
      }
      if (rec.state === 'future' && v.status !== 'future') {
        ctx.addIssue({
          code: 'custom',
          message: 'future_period_requires_future_status',
          path: ['metrics', id],
        });
      }
      if (rec.state !== 'future' && v.status === 'future') {
        ctx.addIssue({
          code: 'custom',
          message: 'future_status_outside_future_period',
          path: ['metrics', id],
        });
      }
    }
    const p = rec.period;
    if (p.granularity === 'custom' && p.from > p.to) {
      ctx.addIssue({ code: 'custom', message: 'range_inverted', path: ['period'] });
    }
  });

const RecordSchema = z
  .object({
    metric: z.enum(RECORDABLE),
    scope: z.enum(['day', 'month', 'year', 'history']),
    value: z.number().int().nonnegative(),
    date: DateString.nullable(),
    month: MonthString.nullable(),
    year: z.number().int().min(2000).max(2200).nullable(),
  })
  .strict()
  .superRefine((r, ctx) => {
    const ok =
      (r.scope === 'day' && r.date !== null) ||
      (r.scope === 'month' && r.month !== null) ||
      (r.scope === 'year' && r.year !== null) ||
      (r.scope === 'history' && r.date !== null);
    if (!ok) ctx.addIssue({ code: 'custom', message: 'record_missing_period' });
  });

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
  });

export type PublicDataset = z.infer<typeof PublicDatasetSchema>;
export type PeriodRecord = z.infer<typeof PeriodRecordSchema>;
