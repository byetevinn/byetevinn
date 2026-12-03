import type { StateFs } from '../filesystem/fs.js';
import { StateError } from '../persistence/types.js';

const LOCK = 'lock.json';

export interface Lock {
  release(): Promise<void>;
}

/**
 * Single-writer lease. A lease older than `ttlMs` is considered abandoned (process died) and is
 * taken over; a live holder is never preempted. Exclusive creation makes acquisition atomic.
 */
export async function acquireLock(
  fs: StateFs,
  owner: string,
  now: () => number,
  ttlMs = 15 * 60_000,
): Promise<Lock> {
  const body = JSON.stringify({ owner, acquiredAt: now() });
  if (!(await fs.createExclusive(LOCK, body))) {
    const current = await fs.read(LOCK);
    let acquiredAt = Number.NaN;
    try {
      acquiredAt = (JSON.parse(current ?? '') as { acquiredAt: number }).acquiredAt;
    } catch {
      /* unreadable lock: treated as stale below */
    }
    if (Number.isFinite(acquiredAt) && now() - acquiredAt < ttlMs) throw new StateError('LOCKED');
    await fs.remove(LOCK);
    if (!(await fs.createExclusive(LOCK, body))) throw new StateError('LOCKED');
  }
  return {
    async release() {
      const current = await fs.read(LOCK);
      if (current === body) await fs.remove(LOCK);
    },
  };
}
