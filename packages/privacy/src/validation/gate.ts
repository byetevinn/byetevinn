import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import { PrivacyError, type Diagnostic, type PrivacyErrorCode } from './errors.js';
import {
  DEFAULT_POLICY,
  validatePolicy,
  type SuppressionEvidence,
  type SuppressionPolicy,
} from '../suppression/policy.js';
import { safePath } from './safe-path.js';
import { findSensitiveStrings } from './scan.js';
import { canonicalDigest, deepFreeze, sealDigest, verifySeal } from './integrity.js';
import type { PreviousStateKind } from '../suppression/parent-safety.js';
import { applySuppression } from '../suppression/suppress.js';

declare const approved: unique symbol;
/** Only `publishDataset` can produce this type: publishers must accept nothing else. */
export type ApprovedDataset = PublicDataset & { readonly [approved]: true };

/** Instance -> canonical digest taken at approval time (identity AND content are checked). */
const APPROVED_INSTANCES = new WeakMap<object, string>();

function register(final: PublicDataset): ApprovedDataset {
  const frozen = deepFreeze(final);
  APPROVED_INSTANCES.set(frozen, canonicalDigest(frozen));
  return frozen as ApprovedDataset;
}

/**
 * Runtime check: the object was produced by this module AND its content still matches the digest
 * recorded at approval (any later mutation, nested or not, is detected). The object is also deeply
 * frozen, so in-place mutation throws in strict mode.
 */
export function isApprovedDataset(value: unknown): value is ApprovedDataset {
  if (typeof value !== 'object' || value === null) return false;
  const digest = APPROVED_INSTANCES.get(value);
  return digest !== undefined && digest === canonicalDigest(value);
}

export interface PublicationSeal {
  digest: string;
  mac: string;
}

/** Seals an approved dataset (trusted boundary only: needs the key). */
export function sealApproved(approvedData: ApprovedDataset, key: string): PublicationSeal {
  if (!isApprovedDataset(approvedData)) throw new PrivacyError('NOT_AUTHORIZED');
  const digest = canonicalDigest(approvedData);
  return { digest, mac: sealDigest(digest, key) };
}

/**
 * Persisted flow: re-admits a stored snapshot only if schema, sensitive-content scan, digest and
 * provenance seal all check out. The seal is verified with a key from the trusted boundary; hashes
 * declared by the caller alone are never enough.
 */
export function loadSealedDataset(
  raw: unknown,
  seal: unknown,
  key: string,
  opts: { allowSynthetic?: boolean; allowLocalOnly?: boolean } = {},
): ApprovedDataset {
  const s = seal as Partial<PublicationSeal> | null;
  if (!s || typeof s.digest !== 'string' || typeof s.mac !== 'string')
    throw new PrivacyError('SEAL_INVALID');
  assertClean(raw);
  const data = parseStrict(raw);
  if (data.synthetic !== (opts.allowSynthetic === true))
    throw new PrivacyError('SYNTHETIC_MISMATCH');
  if (
    (data.localOnly === true || data.activityScope === 'account-activity') &&
    opts.allowLocalOnly !== true
  )
    throw new PrivacyError('NOT_AUTHORIZED');
  if (canonicalDigest(data) !== s.digest || !verifySeal(s.digest, s.mac, key))
    throw new PrivacyError('SEAL_INVALID');
  return register(data);
}

export interface PublishContext {
  /** Explicit maintainer authorization for aggregated disclosure. Fail-closed when false. */
  authorized: boolean;
  /** Set only for development/preview runs with fixtures; real publication leaves it unset. */
  allowSynthetic?: boolean;
  /** Set only for local-only aggregations (e.g. own private repos); never set by public publishers. */
  allowLocalOnly?: boolean;
}

export interface PublishOptions {
  policy?: SuppressionPolicy;
  /**
   * Previously published snapshot, the explicit declaration that this is the first publication, or
   * `invalidated` (previous snapshot exists but was produced under a different authorization).
   * Required: omitting it would silently disable snapshot-based protections (fail-closed).
   */
  previous: PublicDataset | 'first-publication' | 'invalidated';
  /** Private-only event-count evidence for protected metrics; never persisted in public artifacts. */
  evidence?: SuppressionEvidence;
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
  if ((data.localOnly === true || policy.localOnly) && ctx.allowLocalOnly !== true)
    throw new PrivacyError('NOT_AUTHORIZED');
  if (
    (data.activityScope === 'account-activity' || policy.accountActivity) &&
    (!data.localOnly || !policy.localOnly || policy.publicOrigin || ctx.allowLocalOnly !== true)
  )
    throw new PrivacyError('NOT_AUTHORIZED');
  const previousKind: PreviousStateKind =
    options?.previous === 'first-publication'
      ? 'first-publication'
      : options?.previous === 'invalidated'
        ? 'invalidated'
        : 'dataset';
  const previous = resolvePrevious(options?.previous, data);
  let suppressed: PublicDataset;
  try {
    suppressed = applySuppression(data, policy, previous, options?.evidence, previousKind);
  } catch {
    throw new PrivacyError('SUPPRESSION_FAILED');
  }
  const final = parseStrict(suppressed);
  assertClean(final);
  return register(final);
}
