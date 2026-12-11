import { z } from 'zod';
import { isValidValue, METRICS, METRIC_IDS, type MetricId } from '../metrics/catalog.js';
import { MetricValueSchema } from '../metrics/metric-value.js';
import { PeriodSchema } from '../periods/period.js';
import { relationIssues } from '../metrics/relations.js';

const metricsShape = Object.fromEntries(
  METRIC_IDS.map((id) => [id, MetricValueSchema.optional()]),
) as Record<MetricId, z.ZodOptional<typeof MetricValueSchema>>;

/** Strict: only catalog metrics, no extra keys. */
const MetricsSchema = z.object(metricsShape).strict();

/** Entries with a value; an explicit `undefined` never reaches comparisons or the gate. */
export function definedMetrics(
  metrics: z.infer<typeof MetricsSchema>,
): Array<[MetricId, z.infer<typeof MetricValueSchema>]> {
  return (
    Object.entries(metrics) as Array<[MetricId, z.infer<typeof MetricValueSchema> | undefined]>
  ).filter((e): e is [MetricId, z.infer<typeof MetricValueSchema>] => e[1] !== undefined);
}

export const PeriodRecordSchema = z
  .object({
    period: PeriodSchema,
    /** Completeness of the period itself. */
    state: z.enum(['complete', 'partial', 'future']),
    metrics: MetricsSchema,
    /** Merged PRs whose creation falls in this period (for exact custom-interval mergeRate). */
    cohortMerged: z.number().int().nonnegative().optional(),
  })
  .strict()
  .superRefine((rec, ctx) => {
    for (const [id, v] of definedMetrics(rec.metrics)) {
      const bad = (message: string): void =>
        void ctx.addIssue({ code: 'custom', message, path: ['metrics', id] });
      if (v.value !== null && !isValidValue(METRICS[id], v.value)) bad('value_out_of_range');
      if (rec.state === 'future' && v.status !== 'future')
        bad('future_period_requires_future_status');
      if (rec.state !== 'future' && v.status === 'future')
        bad('future_status_outside_future_period');
      if (rec.state === 'complete' && v.status === 'partial')
        bad('partial_status_in_complete_period');
      if (rec.state === 'partial' && (v.status === 'observed' || v.status === 'zero'))
        bad('exact_status_in_partial_period');
    }
    const p = rec.period;
    if (p.granularity === 'custom' && p.from > p.to) {
      ctx.addIssue({ code: 'custom', message: 'range_inverted', path: ['period'] });
    }
    if (rec.cohortMerged !== undefined) {
      const prs = rec.metrics.prsCreated;
      if (rec.state === 'future') {
        ctx.addIssue({
          code: 'custom',
          message: 'cohort_in_future_period',
          path: ['cohortMerged'],
        });
      } else if (
        !prs ||
        prs.status === 'suppressed' ||
        prs.status === 'unavailable' ||
        prs.value === null
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'cohort_without_prs_created',
          path: ['cohortMerged'],
        });
      } else if (rec.cohortMerged > prs.value) {
        ctx.addIssue({
          code: 'custom',
          message: 'cohort_exceeds_prs_created',
          path: ['cohortMerged'],
        });
      }
    }
    for (const i of relationIssues(rec.metrics)) ctx.addIssue({ code: 'custom', ...i });
  });

export type PeriodRecord = z.infer<typeof PeriodRecordSchema>;
