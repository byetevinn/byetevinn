import { GithubError, isRetryable } from '../diagnostics/errors.js';

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY: RetryOptions = { maxAttempts: 4, baseDelayMs: 500, maxDelayMs: 60_000 };

export interface DelayHints {
  /** `Retry-After` header in seconds. */
  retryAfterSec?: number | undefined;
  /** `X-RateLimit-Reset` epoch seconds, used when quota is exhausted. */
  resetEpochSec?: number | undefined;
  nowMs: number;
}

/** Exponential backoff with full jitter; server hints take precedence as a lower bound. */
export function computeDelay(
  attempt: number,
  opts: RetryOptions,
  hints: DelayHints,
  random: () => number,
): number {
  const backoff = Math.min(opts.maxDelayMs, opts.baseDelayMs * 2 ** attempt) * random();
  const hinted =
    hints.retryAfterSec !== undefined
      ? hints.retryAfterSec * 1000
      : hints.resetEpochSec !== undefined
        ? Math.max(0, hints.resetEpochSec * 1000 - hints.nowMs)
        : 0;
  return Math.min(opts.maxDelayMs, Math.max(backoff, hinted));
}

export interface RetryEnv {
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  now: () => number;
  onRetry?: () => void;
}

export async function withRetry<T>(
  run: () => Promise<T>,
  opts: RetryOptions,
  env: RetryEnv,
  hintsOf: (e: GithubError) => Omit<DelayHints, 'nowMs'>,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      const retryable = e instanceof GithubError && isRetryable(e.kind);
      if (!retryable || attempt + 1 >= opts.maxAttempts || signal?.aborted) throw e;
      env.onRetry?.();
      await env.sleep(computeDelay(attempt, opts, { ...hintsOf(e), nowMs: env.now() }, env.random));
    }
  }
}
