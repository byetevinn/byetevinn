import type { DatasetState } from './dataset-client.js';

/** Base refresh interval (5 min, the nominal sync cadence); the README/GitHub caches are slower still. */
export const POLL_BASE_MS = 300_000;
export const POLL_MAX_MS = 1_800_000;

/**
 * Delay before the next automatic refresh: back off (x2, capped) after a failed or superseded load,
 * return to the base interval after a clean one. A blocked/invalidated dataset also backs off: there
 * is nothing new to fetch until the maintainer publishes again.
 */
export function nextPollDelay(current: number, last: DatasetState | null): number {
  const failed = last === null || last.errorCode !== null || last.status !== 'ready';
  return failed ? Math.min(current * 2, POLL_MAX_MS) : POLL_BASE_MS;
}
