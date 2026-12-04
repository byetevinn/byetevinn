import { METRIC_IDS, MetricValueSchema, PeriodSchema } from '@byetevinn/contracts';
import { z } from 'zod';

export const EXPORT_SCHEMA_VERSION = '2.2.0' as const;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const OptYear = z.string().regex(/^(\d{4})?$/);
const OptDate = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/);
const Interval = z.object({ start: IsoDate, end: IsoDate }).strict();

const CompareSideSchema = z
  .object({
    label: z
      .string()
      .regex(
        /^(\d{4}(-\d{2})?( → \d{4}-\d{2}-\d{2})?|\d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2}| → )?$/,
      ),
    interval: Interval.nullable(),
    total: z.number().nullable(),
    counted: z.number().int().nonnegative(),
    coverage: z.enum(['exact', 'partial', 'none']),
  })
  .strict();

/** Versioned contract of the filtered JSON export (validated at runtime before download). */
export const ExportSchema = z
  .object({
    exportSchemaVersion: z.literal(EXPORT_SCHEMA_VERSION),
    datasetSchemaVersion: z.string(),
    methodologyVersion: z.string(),
    /** True for synthetic previews: never real maintainer metrics. */
    synthetic: z.boolean(),
    dataScope: z.enum(['public-sources', 'private-aggregates', 'mixed', 'synthetic']),
    displayTimezone: z.literal('America/Sao_Paulo'),
    referenceDate: IsoDate,
    filters: z
      .object({
        metric: z.enum(METRIC_IDS),
        granularity: z.enum(['day', 'month', 'year']),
        range: z.enum(['30d', '365d', 'history', 'year', 'month', 'custom']),
        // Echoed filters are format-validated (or empty): free text never reaches an export.
        year: OptYear,
        month: z.string().regex(/^(\d{4}-(0[1-9]|1[0-2]))?$/),
        from: OptDate,
        to: OptDate,
        compare: z.enum(['none', 'prev-month', 'prev-year', 'years', 'periods']).optional(),
        ya: OptYear.optional(),
        yb: OptYear.optional(),
        af: OptDate.optional(),
        at: OptDate.optional(),
        bf: OptDate.optional(),
        bt: OptDate.optional(),
      })
      .strict(),
    selection: z
      .object({
        requested: Interval.nullable(),
        represented: Interval.nullable(),
        coverage: z.enum(['exact', 'partial', 'none']),
        boundaryPeriods: z.array(z.string()),
        issues: z.array(z.string()),
      })
      .strict(),
    comparison: z
      .object({
        mode: z.enum(['prev-month', 'prev-year', 'years', 'periods']),
        metric: z.enum(METRIC_IDS),
        unit: z.enum([
          'contributions',
          'commits',
          'pull_requests',
          'issues',
          'reviews',
          'lines',
          'days',
          'ratio',
          'seconds',
          'commits_per_day',
          'prs_per_week',
        ]),
        granularity: z.enum(['day', 'month', 'year']),
        a: CompareSideSchema,
        b: CompareSideSchema,
        comparable: z.boolean(),
        delta: z.number().nullable(),
        ratioPercent: z.number().nullable(),
        reason: z.string().optional(),
      })
      .strict()
      .nullable()
      .optional(),
    periods: z.array(
      z
        .object({
          period: PeriodSchema,
          state: z.enum(['complete', 'partial', 'future']),
          metric: z.enum(METRIC_IDS),
          value: MetricValueSchema,
        })
        .strict(),
    ),
  })
  .strict();

export type FilteredJsonExport = z.infer<typeof ExportSchema>;
