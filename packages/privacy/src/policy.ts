import { z } from 'zod';
import { PrivacyError } from './errors.js';

export const PolicySchema = z
  .object({
    /** Non-zero counts below this are hidden. Min 2: a threshold of 1 hides nothing. */
    minCount: z.number().int().min(2).max(1000),
  })
  .strict();

export type SuppressionPolicy = z.infer<typeof PolicySchema>;

export const DEFAULT_POLICY: SuppressionPolicy = { minCount: 5 };

export function validatePolicy(input: unknown): SuppressionPolicy {
  const parsed = PolicySchema.safeParse(input);
  if (!parsed.success) throw new PrivacyError('POLICY_INVALID');
  return parsed.data;
}
