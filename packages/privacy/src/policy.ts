import { z } from 'zod';
import { PrivacyError } from './errors.js';

export const PolicySchema = z
  .object({
    /** Non-zero counts below this are hidden. Min 2: a threshold of 1 hides nothing. */
    minCount: z.number().int().min(2).max(1000),
    /** Languages below this share are not published (and the rest is rounded to whole percent). */
    minLanguagePercent: z.number().min(0.5).max(50).default(1),
  })
  .strict();

export type SuppressionPolicy = z.input<typeof PolicySchema>;
export type ResolvedPolicy = z.output<typeof PolicySchema>;

export const DEFAULT_POLICY: ResolvedPolicy = { minCount: 5, minLanguagePercent: 1 };

export function validatePolicy(input: unknown): ResolvedPolicy {
  const parsed = PolicySchema.safeParse(input);
  if (!parsed.success) throw new PrivacyError('POLICY_INVALID');
  return parsed.data;
}
