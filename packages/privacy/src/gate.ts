import { PublicDatasetSchema, type PublicDataset } from './schema.js';
import { findSensitiveStrings } from './scan.js';

export class PrivacyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivacyError';
  }
}

export interface PublishContext {
  /** Explicit maintainer authorization for aggregated disclosure. Fail-closed when false. */
  authorized: boolean;
}

/**
 * Fail-closed gate: throws unless authorized, schema-valid (strict allowlist) and free of
 * sensitive strings. Error messages never echo the offending values.
 */
export function assertPublishable(input: unknown, ctx: PublishContext): PublicDataset {
  if (!ctx.authorized) throw new PrivacyError('publication not authorized');
  const findings = findSensitiveStrings(input);
  if (findings.length > 0) {
    const detail = findings.map((f) => `${f.rule}@${f.path}`).join(', ');
    throw new PrivacyError(`sensitive content detected: ${detail}`);
  }
  const parsed = PublicDatasetSchema.safeParse(input);
  if (!parsed.success) {
    const paths = parsed.error.issues.map((i) => i.path.join('.') || '$').join(', ');
    throw new PrivacyError(`schema validation failed at: ${paths}`);
  }
  return parsed.data;
}
