import { z } from 'zod';

const Status = z.enum(['observed', 'zero', 'unavailable', 'incomplete', 'partial', 'future']);

/** A metric value never conflates "zero observed" with "no data". */
const Metric = z
  .object({
    status: Status,
    value: z.number().int().nonnegative().nullable(),
    suppressed: z.boolean(),
  })
  .strict();

const Period = z
  .object({
    period: z.string().regex(/^\d{4}(-\d{2})?$/),
    metrics: z.record(z.string().regex(/^[a-zA-Z]{1,40}$/), Metric),
  })
  .strict();

/** Strict allowlist: unknown fields are rejected at every level. */
export const PublicDatasetSchema = z
  .object({
    schemaVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    generatedAt: z.iso.datetime(),
    lastSuccessfulSyncAt: z.iso.datetime().nullable(),
    displayTimezone: z.literal('America/Sao_Paulo'),
    periods: z.array(Period),
  })
  .strict();

export type PublicDataset = z.infer<typeof PublicDatasetSchema>;
