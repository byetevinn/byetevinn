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

function isSecondaryRateLimit(data: unknown): boolean {
  if (!data || typeof data !== 'object') return false;
  const msg = (data as { message?: unknown }).message;
  return typeof msg === 'string' && /secondary rate limit|rate limit/i.test(msg);
}

export function classifyStatus(
  status: number,
  headers: Record<string, string>,
  data?: unknown,
): GithubErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 404) return 'not-found';
  if (status === 429) return 'rate-limited';
  if (status === 403) {
    const limited =
      headers['retry-after'] !== undefined ||
      headers['x-ratelimit-remaining'] === '0' ||
      isSecondaryRateLimit(data);
    return limited ? 'rate-limited' : 'forbidden';
  }
  if (status >= 500) return 'server';
  return 'unknown';
}

export function isRetryable(kind: GithubErrorKind): boolean {
  return kind === 'rate-limited' || kind === 'server' || kind === 'timeout';
}

export function toGithubError(
  status: number,
  headers: Record<string, string>,
  data?: unknown,
): GithubError {
  const kind = classifyStatus(status, headers, data);
  const hints: { retryAfterSec?: number; resetEpochSec?: number } = {};
  if (headers['retry-after'] !== undefined) hints.retryAfterSec = Number(headers['retry-after']);
  else if (headers['x-ratelimit-remaining'] === '0' && headers['x-ratelimit-reset'] !== undefined)
    hints.resetEpochSec = Number(headers['x-ratelimit-reset']);
  else if (kind === 'rate-limited') hints.retryAfterSec = 60;
  return new GithubError(kind, status, `GitHub request failed: ${kind} (HTTP ${status})`, hints);
}
