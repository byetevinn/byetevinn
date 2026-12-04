import { randomBytes } from 'node:crypto';
import type { StateFs } from '../filesystem/fs.js';
import { StateError } from '../persistence/types.js';

const LOCK = 'lock.json';

/** Longer than the longest job (workflow: 20 min); live holders also renew, so this is only the abandonment bound. */
export const LEASE_TTL_MS = 30 * 60_000;

export interface Lock {
  /** Unique identity of this lease (never reused, never the owner label). */
  readonly token: string;
  /** Extends the lease. Throws `LOCK_LOST` when another holder took over or the lock vanished. */
  renew(): Promise<void>;
  /** Fencing check used before every write: still the holder, and renews while at it. */
  assertHeld(): Promise<void>;
  release(): Promise<void>;
}

interface Body {
  owner: string;
  token: string;
  acquiredAt: number;
  renewedAt: number;
}

const parse = (raw: string | null): Body | null => {
  try {
    const b = JSON.parse(raw ?? '') as Partial<Body>;
    return typeof b.token === 'string' && Number.isFinite(b.renewedAt) ? (b as Body) : null;
  } catch {
    return null;
  }
};

/**
 * Single-writer, renewable lease with a unique token. Acquisition is atomic (exclusive create); the
 * takeover of an expired lease is a compare-and-swap against the exact stale content, so two
 * contenders can never both win and a fresh lease is never removed. A holder that lost its lease
 * (expired and taken over) is rejected by `assertHeld` instead of silently overwriting the new
 * holder's state. A live holder is never preempted.
 */
export async function acquireLock(
  fs: StateFs,
  owner: string,
  now: () => number,
  ttlMs = LEASE_TTL_MS,
): Promise<Lock> {
  const token = randomBytes(16).toString('hex');
  const acquiredAt = now();
  const make = (renewedAt: number): string =>
    JSON.stringify({ owner, token, acquiredAt, renewedAt } satisfies Body);
  let current = make(acquiredAt);
  if (!(await fs.createExclusive(LOCK, current))) {
    const seen = await fs.read(LOCK);
    const held = parse(seen);
    if (held !== null && now() - held.renewedAt < ttlMs) throw new StateError('LOCKED');
    // Expired or unreadable: replace exactly what was observed, nothing newer.
    if (!(await fs.swap(LOCK, seen, current))) throw new StateError('LOCKED');
  }
  const renew = async (): Promise<void> => {
    const seen = await fs.read(LOCK);
    if (parse(seen)?.token !== token) throw new StateError('LOCK_LOST');
    const next = make(now());
    if (!(await fs.swap(LOCK, seen, next))) throw new StateError('LOCK_LOST');
    current = next;
  };
  return {
    token,
    renew,
    // Fencing is a cheap read on every write; the lease is only rewritten when a third of it is gone.
    async assertHeld() {
      const held = parse(await fs.read(LOCK));
      if (held?.token !== token) throw new StateError('LOCK_LOST');
      if (now() - held.renewedAt >= ttlMs / 3) await renew();
    },
    async release() {
      const seen = await fs.read(LOCK);
      if (parse(seen)?.token === token) await fs.remove(LOCK);
    },
  };
}

const FENCED = new WeakSet<object>();

/** True for a filesystem returned by `fenceFs`: maintenance operations require one. */
export const isFenced = (fs: StateFs): boolean => FENCED.has(fs);

/**
 * Wraps the port so EVERY mutation is preceded by the fencing check: a writer that lost its lease
 * gets `LOCK_LOST` and the write does not happen. The lock file itself is never fenced.
 */
export function fenceFs(fs: StateFs, lock: Lock): StateFs {
  const guard = async <T>(path: string, op: () => Promise<T>): Promise<T> => {
    if (path !== LOCK) await lock.assertHeld();
    return op();
  };
  const fenced: StateFs = {
    read: (p) => fs.read(p),
    list: (d) => fs.list(d),
    writeAtomic: (p, d) => guard(p, () => fs.writeAtomic(p, d)),
    createExclusive: (p, d) => guard(p, () => fs.createExclusive(p, d)),
    rename: (a, b) => guard(a, () => fs.rename(a, b)),
    remove: (p) => guard(p, () => fs.remove(p)),
    swap: (p, e, d) => guard(p, () => fs.swap(p, e, d)),
  };
  FENCED.add(fenced);
  return fenced;
}

/** Runs a maintenance task (backup, restore, retention) under the single-writer lease. */
export async function withStateLock<T>(
  fs: StateFs,
  owner: string,
  now: () => number,
  task: (fenced: StateFs) => Promise<T>,
): Promise<T> {
  const lock = await acquireLock(fs, owner, now);
  try {
    return await task(fenceFs(fs, lock));
  } finally {
    await lock.release();
  }
}
