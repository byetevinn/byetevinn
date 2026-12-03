import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { PrivacyError, type Diagnostic, type PrivacyErrorCode } from './errors.js';
import { DEFAULT_POLICY, validatePolicy, type SuppressionPolicy } from '../suppression/policy.js';
import { safePath } from './safe-path.js';
import { findSensitiveStrings } from './scan.js';
import { applySuppression } from '../suppression/suppress.js';

declare const approved: unique symbol;
/** Only `publishDataset` can produce this type: publishers must accept nothing else. */
export type ApprovedDataset = PublicDataset & { readonly [approved]: true };

const APPROVED_INSTANCES = new WeakSet<object>();

/** Runtime provenance check: true only for objects returned by `publishDataset` in this process. */
export function isApprovedDataset(value: unknown): value is ApprovedDataset {
  return typeof value === 'object' && value !== null && APPROVED_INSTANCES.has(value);
}

export interface PublishContext {
  /** Explicit maintainer authorization for aggregated disclosure. Fail-closed when false. */
  authorized: boolean;
  /** Set only for development/preview runs with fixtures; real publication leaves it unset. */
  allowSynthetic?: boolean;
}

export interface PublishOptions {
  policy?: SuppressionPolicy;
  /**
   * Previously published snapshot, the explicit declaration that this is the first publication, or
   * `invalidated` (previous snapshot exists but was produced under a different authorization).
   * Required: omitting it would silently disable snapshot-based protections (fail-closed).
   */
  previous: PublicDataset | 'first-publication' | 'invalidated';
}

function parseStrict(input: unknown, code: PrivacyErrorCode = 'SCHEMA_INVALID'): PublicDataset {
  const parsed = PublicDatasetSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  // Only issue codes, our own constant custom codes and sanitized paths: never zod messages.
  const diagnostics: Diagnostic[] = parsed.error.issues.map((i) => ({
    code: i.code === 'custom' && /^[a-z_]+$/.test(i.message) ? i.message : i.code,
    path: safePath(i.path),
  }));
  throw new PrivacyError(code, diagnostics);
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

/** Previous state must be explicit, valid and not newer than the dataset being published. */
function resolvePrevious(
  previous: PublishOptions['previous'] | undefined,
  data: PublicDataset,
): PublicDataset | undefined {
  if (previous === undefined) throw new PrivacyError('PREVIOUS_STATE_MISSING');
  // 'invalidated': a previous snapshot exists but must not constrain or feed this one (the
  // authorization or methodology it was produced under changed). It is never treated as absent.
  if (previous === 'first-publication' || previous === 'invalidated') return undefined;
  assertClean(previous);
  const parsed = parseStrict(previous, 'PREVIOUS_STATE_INVALID');
  if (Date.parse(parsed.generatedAt) > Date.parse(data.generatedAt))
    throw new PrivacyError('PREVIOUS_STATE_INCONSISTENT');
  return parsed;
}

/**
 * The only route to a publishable dataset. Fail-closed order: authorization, sensitive-content
 * scan, strict contract validation, mandatory suppression, then re-validation and re-scan of the
 * suppressed result. Suppression cannot be skipped or parameterised below the policy minimum.
 */
export function publishDataset(
  input: unknown,
  ctx: PublishContext,
  options: PublishOptions,
): ApprovedDataset {
  if (!ctx.authorized) throw new PrivacyError('NOT_AUTHORIZED');
  const policy = validatePolicy(options?.policy ?? DEFAULT_POLICY);
  assertClean(input);
  const data = parseStrict(input);
  if (data.synthetic !== (ctx.allowSynthetic === true))
    throw new PrivacyError('SYNTHETIC_MISMATCH');
  const previous = resolvePrevious(options?.previous, data);
  let suppressed: PublicDataset;
  try {
    suppressed = applySuppression(data, policy, previous);
  } catch {
    throw new PrivacyError('SUPPRESSION_FAILED');
  }
  const final = parseStrict(suppressed);
  assertClean(final);
  APPROVED_INSTANCES.add(final);
  return final as ApprovedDataset;
}
