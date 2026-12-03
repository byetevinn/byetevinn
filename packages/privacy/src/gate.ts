import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { PrivacyError, type Diagnostic } from './errors.js';
import { DEFAULT_POLICY, validatePolicy, type SuppressionPolicy } from './policy.js';
import { safePath } from './safe-path.js';
import { findSensitiveStrings } from './scan.js';
import { applySuppression } from './suppress.js';

declare const approved: unique symbol;
/** Only `publishDataset` can produce this type: publishers must accept nothing else. */
export type ApprovedDataset = PublicDataset & { readonly [approved]: true };

export interface PublishContext {
  /** Explicit maintainer authorization for aggregated disclosure. Fail-closed when false. */
  authorized: boolean;
}

export interface PublishOptions {
  policy?: SuppressionPolicy;
  /** Previously published snapshot, for sticky suppression. */
  previous?: PublicDataset;
}

function parseStrict(input: unknown): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  // Only issue codes, our own constant custom codes and sanitized paths: never zod messages.
  const diagnostics: Diagnostic[] = parsed.error.issues.map((i) => ({
    code: i.code === 'custom' && /^[a-z_]+$/.test(i.message) ? i.message : i.code,
    path: safePath(i.path),
  }));
  throw new PrivacyError('SCHEMA_INVALID', diagnostics);
}

function assertClean(input: unknown): void {
  const findings = findSensitiveStrings(input);
  if (findings.length > 0) {
    throw new PrivacyError(
      'SENSITIVE_CONTENT',
      findings.map((f) => ({ code: f.rule, path: f.path })),
    );
  }
}

/**
 * The only route to a publishable dataset. Fail-closed order: authorization, sensitive-content
 * scan, strict contract validation, mandatory suppression, then re-validation and re-scan of the
 * suppressed result. Suppression cannot be skipped or parameterised below the policy minimum.
 */
export function publishDataset(
  input: unknown,
  ctx: PublishContext,
  options: PublishOptions = {},
): ApprovedDataset {
  if (!ctx.authorized) throw new PrivacyError('NOT_AUTHORIZED');
  const policy = validatePolicy(options.policy ?? DEFAULT_POLICY);
  assertClean(input);
  const data = parseStrict(input);
  const previous = options.previous === undefined ? undefined : parseStrict(options.previous);
  let suppressed: PublicDataset;
  try {
    suppressed = applySuppression(data, policy, previous);
  } catch {
    throw new PrivacyError('SUPPRESSION_FAILED');
  }
  const final = parseStrict(suppressed);
  assertClean(final);
  return final as ApprovedDataset;
}
