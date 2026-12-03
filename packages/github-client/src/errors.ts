export type GithubErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'rate-limited'
  | 'server'
  | 'timeout'
  | 'aborted'
  | 'partial'
  | 'invalid-response'
  | 'budget-exhausted'
  | 'unknown';

/** Error carrying only sanitized context: never payloads, URLs with ids or tokens. */
export class GithubError extends Error {
  constructor(
    readonly kind: GithubErrorKind,
    readonly status: number | null,
    message: string,
    readonly hints: { retryAfterSec?: number; resetEpochSec?: number } = {},
  ) {
    super(message);
    this.name = 'GithubError';
  }
}

export function classifyStatus(status: number, headers: Record<string, string>): GithubErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not-found';
  if (status === 429) return 'rate-limited';
  if (status === 403) {
    const limited =
      headers['retry-after'] !== undefined || headers['x-ratelimit-remaining'] === '0';
    return limited ? 'rate-limited' : 'forbidden';
  }
  if (status >= 500) return 'server';
  return 'unknown';
}

export function isRetryable(kind: GithubErrorKind): boolean {
  return kind === 'rate-limited' || kind === 'server' || kind === 'timeout';
}

export function toGithubError(status: number, headers: Record<string, string>): GithubError {
  const kind = classifyStatus(status, headers);
  const hints: { retryAfterSec?: number; resetEpochSec?: number } = {};
  if (headers['retry-after'] !== undefined) hints.retryAfterSec = Number(headers['retry-after']);
  else if (headers['x-ratelimit-remaining'] === '0' && headers['x-ratelimit-reset'] !== undefined)
    hints.resetEpochSec = Number(headers['x-ratelimit-reset']);
  return new GithubError(kind, status, `GitHub request failed: ${kind} (HTTP ${status})`, hints);
}
