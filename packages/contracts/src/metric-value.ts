import { z } from 'zod';

const num = z.number().finite();

/**
 * Status, value and suppression are one discriminated union, so incoherent combinations
 * (e.g. "unavailable" with a number, or "zero" with 3) are unrepresentable.
 * Per-metric ranges are enforced against the catalog in the dataset schema.
 */
export const MetricValueSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('observed'), value: num }).strict(),
  z.object({ status: z.literal('zero'), value: z.literal(0) }).strict(),
  /** Period still open: value is a running figure. */
  z.object({ status: z.literal('partial'), value: num }).strict(),
  /** Source coverage incomplete: known lower bound, or nothing. */
  z.object({ status: z.literal('incomplete'), value: num.nullable() }).strict(),
  z.object({ status: z.literal('unavailable'), value: z.null() }).strict(),
  z.object({ status: z.literal('future'), value: z.null() }).strict(),
  /** Hidden by the privacy policy. Never equivalent to zero. */
  z.object({ status: z.literal('suppressed'), value: z.null() }).strict(),
]);

export type MetricValue = z.infer<typeof MetricValueSchema>;
