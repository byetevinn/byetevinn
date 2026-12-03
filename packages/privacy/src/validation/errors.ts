export type PrivacyErrorCode =
  | 'NOT_AUTHORIZED'
  | 'SYNTHETIC_MISMATCH'
  | 'SENSITIVE_CONTENT'
  | 'SCHEMA_INVALID'
  | 'POLICY_INVALID'
  | 'SUPPRESSION_FAILED'
  | 'PREVIOUS_STATE_MISSING'
  | 'PREVIOUS_STATE_INVALID'
  | 'PREVIOUS_STATE_INCONSISTENT'
  | 'SEAL_INVALID';

export interface Diagnostic {
  /** Rule or validation code (never input text). */
  code: string;
  /** Sanitized path. */
  path: string;
}

/** Carries codes and sanitized paths only: no keys, values or upstream payloads. */
export class PrivacyError extends Error {
  constructor(
    readonly code: PrivacyErrorCode,
    readonly diagnostics: Diagnostic[] = [],
  ) {
    const detail = diagnostics.map((d) => `${d.code}@${d.path}`).join(', ');
    super(`privacy gate blocked [${code}]${detail ? `: ${detail}` : ''}`);
    this.name = 'PrivacyError';
  }
}
