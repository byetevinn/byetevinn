import { METRIC_IDS, MetricValueSchema, PeriodSchema } from '@byetevinn/contracts';
import { z } from 'zod';

export const EXPORT_SCHEMA_VERSION = '2.5.0' as const;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const OptYear = z.string().regex(/^(\d{4})?$/);
const OptDate = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/);
const CompareModeSchema = z.enum([
  'none',
  'prev-month',
  'prev-year',
  'years',
  'periods',
  'today',
  'last7',
  'last30',
]);
const Interval = z.object({ start: IsoDate, end: IsoDate }).strict();

const CompareSideSchema = z
  .object({
    label: z.string().regex(/^(\d{4}(-\d{2})?|\d{4}-\d{2}-\d{2} → \d{4}-\d{2}-\d{2})?$/),
    interval: Interval.nullable(),
    total: z.number().nullable(),
    counted: z.number().int().nonnegative(),
    coverage: z.enum(['exact', 'partial', 'none']),
  })
  .strict();

const UNITS = [
  'contributions',
  'commits',
  'pull_requests',
  'issues',
  'reviews',
  'lines',
  'days',
  'percent',
  'seconds',
  'contributions_per_day',
  'commits_per_day',
  'prs_per_week',
] as const;

const PointSide = z
  .object({
    date: z
      .string()
      .regex(/^(\d{4}(-\d{2}){0,2})$/)
      .nullable(),
    value: z.number().nullable(),
    status: z.string().nullable(),
  })
  .strict();

/** One A/B series: a metric, or `events` (the grouped sum of compatible events, never official contributions). */
export const ComparisonSeriesSchema = z
  .object({
    id: z.enum(METRIC_IDS),
    metrics: z.array(z.enum(METRIC_IDS)),
    unit: z.enum(UNITS),
    mode: z.enum(['grouped', 'separate']),
    granularity: z.enum(['day', 'month', 'year']),
    a: CompareSideSchema,
    b: CompareSideSchema,
    comparable: z.boolean(),
    delta: z.number().nullable(),
    ratioPercent: z.number().nullable(),
    durationMismatch: z.boolean(),
    daysA: z.number().nullable(),
    daysB: z.number().nullable(),
    dailyAverage: z.object({ a: z.number(), b: z.number(), delta: z.number() }).strict().nullable(),
    reason: z.string().optional(),
    /** Relative positions (1-based) with the real date of each side; `null` = real gap. */
    points: z.array(
      z.object({ index: z.number().int().positive(), a: PointSide, b: PointSide }).strict(),
    ),
  })
  .strict();

export type ComparisonSeriesExport = z.infer<typeof ComparisonSeriesSchema>;

/** Versioned contract of the filtered JSON export (validated at runtime before download). */
export const ExportSchema = z
  .object({
    exportSchemaVersion: z.literal(EXPORT_SCHEMA_VERSION),
    datasetSchemaVersion: z.string(),
    methodologyVersion: z.string(),
    /** True for synthetic previews: never real maintainer metrics. */
    synthetic: z.boolean(),
    dataScope: z.enum(['public-sources', 'private-aggregates', 'mixed', 'synthetic']),
    /** Present only when the dataset declares them (account-activity snapshots are local-only). */
    activityScope: z.enum(['repo-owned', 'account-activity']).optional(),
    localOnly: z.literal(true).optional(),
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
        compare: CompareModeSchema.optional(),
        /** Multi-selection (empty for a single metric) and the requested grouping mode. */
        metrics: z.array(z.enum(METRIC_IDS)).optional(),
        compareGroupMode: z.enum(['grouped', 'separate']).optional(),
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
        mode: CompareModeSchema.exclude(['none']),
        metric: z.enum(METRIC_IDS),
        unit: z.enum([
          'contributions',
          'commits',
          'pull_requests',
          'issues',
          'reviews',
          'lines',
          'days',
          'percent',
          'seconds',
          'contributions_per_day',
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
    comparisonSeries: z.array(ComparisonSeriesSchema).optional(),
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
