import { randomBytes } from 'node:crypto';
import type { Precommit, StateFs } from '../filesystem/fs.js';
import { StateError } from '../persistence/types.js';

const DIR = 'lock';
/** Pre-generation lease file (read-only compatibility: it counts as generation 0). */
const LEGACY = 'lock.json';

/** Longer than the longest job (workflow: 20 min); live holders also renew, so this is only the abandonment bound. */
export const LEASE_TTL_MS = 30 * 60_000;

export interface Lock {
  /** Unique identity of this lease (never reused, never the owner label). */
  readonly token: string;
  /** Fencing epoch: generation of the lease record this holder wrote last (strictly increasing). */
  epoch(): number;
  /** Extends the lease. Throws `LOCK_LOST` when another holder took over. */
  renew(): Promise<void>;
  /** Fencing check run before and (via the adapter's `precommit`) right at every write; renews when due. */
  assertHeld(): Promise<void>;
  /** Releases only the lease this holder wrote: a newer holder's lease is never touched. */
  release(): Promise<void>;
}

interface Body {
  owner: string;
  token: string;
  acquiredAt: number;
  renewedAt: number;
  released?: boolean;
}

const parse = (raw: string | null): Body | null => {
  try {
    const b = JSON.parse(raw ?? '') as Partial<Body>;
    return typeof b.token === 'string' && Number.isFinite(b.renewedAt) ? (b as Body) : null;
  } catch {
    return null;
  }
};

const pathOf = (gen: number): string => `${DIR}/${String(gen).padStart(12, '0')}.json`;
const GEN = /^(\d{12})\.json$/;

/** True for any path that belongs to the lease itself (never fenced, or the lease could not be taken). */
export const isLeasePath = (path: string): boolean => path === LEGACY || path.startsWith(`${DIR}/`);

async function current(fs: StateFs): Promise<{ gen: number; body: Body | null; names: string[] }> {
  const names = await fs.list(DIR);
  const gens = names.map((n) => GEN.exec(n)?.[1]).filter((g): g is string => g !== undefined);
  if (gens.length > 0) {
    const gen = Math.max(...gens.map(Number));
    return { gen, body: parse(await fs.read(pathOf(gen))), names };
  }
  return { gen: 0, body: parse(await fs.read(LEGACY)), names };
}

/**
 * Single-writer, renewable lease built on ONE primitive that is atomic on every adapter: exclusive
 * create. The lease is a register of generations (`lock/<gen>.json`, written once, never modified):
 * acquisition, renewal, takeover and release each create generation N+1 and exactly one contender
 * can win it, so there is no read-modify-write window, no "park and put back", and no way to remove
 * or overwrite someone else's lease. A holder is current iff generation `epoch+1` does not exist.
 *
 * Guarantee (and its limit): a write is accepted only if the holder is current AND its lease is
 * younger than ttl/3 (otherwise it renews by CAS first), and the adapter re-runs that check
 * immediately before the visible step. A competitor can only take over a lease older than ttl, so a
 * stale writer can slip through only if it is suspended for more than 2/3 of the TTL (20 min by
 * default) between that last check and one syscall. `now` is a LEASE clock (real time, not the
 * business timestamp of the run) and holders must agree on it within that margin.
 */
export async function acquireLock(
  fs: StateFs,
  owner: string,
  now: () => number,
  ttlMs = LEASE_TTL_MS,
): Promise<Lock> {
  const token = randomBytes(16).toString('hex');
  const acquiredAt = now();
  const make = (renewedAt: number, released = false): string =>
    JSON.stringify({ owner, token, acquiredAt, renewedAt, released } satisfies Body);
  let gen = -1;
  let renewedAt = 0;
  const cleanup = async (upTo: number, names: string[]): Promise<void> => {
    for (const n of names) {
      const g = GEN.exec(n)?.[1];
      if (g !== undefined && Number(g) < upTo)
        await fs.remove(`${DIR}/${n}`).catch(() => undefined);
    }
  };
  for (let attempt = 0; attempt < 3 && gen < 0; attempt++) {
    const seen = await current(fs);
    const held = seen.body;
    if (held !== null && held.released !== true && now() - held.renewedAt < ttlMs)
      throw new StateError('LOCKED');
    // Free, expired or unreadable: contend for the next generation. Only one create can win.
    const at = now();
    if (await fs.createExclusive(pathOf(seen.gen + 1), make(at))) {
      gen = seen.gen + 1;
      renewedAt = at;
      await cleanup(gen - 1, seen.names);
    }
  }
  if (gen < 0) throw new StateError('LOCKED');

  const renew = async (): Promise<void> => {
    const at = now();
    if (!(await fs.createExclusive(pathOf(gen + 1), make(at)))) throw new StateError('LOCK_LOST');
    await fs.remove(pathOf(gen - 1)).catch(() => undefined);
    gen += 1;
    renewedAt = at;
  };
  return {
    token,
    epoch: () => gen,
    renew,
    async assertHeld() {
      // Current iff my record is still there with my token and nobody created the next generation.
      if (parse(await fs.read(pathOf(gen)))?.token !== token) throw new StateError('LOCK_LOST');
      if ((await fs.read(pathOf(gen + 1))) !== null) throw new StateError('LOCK_LOST');
      if (now() - renewedAt >= ttlMs / 3) await renew();
    },
    async release() {
      // Conditional by construction: creating gen+1 fails if a newer holder already wrote it.
      await fs.createExclusive(pathOf(gen + 1), make(0, true));
    },
  };
}

const FENCED = new WeakSet<object>();

/** True for a filesystem returned by `fenceFs`: maintenance operations require one. */
export const isFenced = (fs: StateFs): boolean => FENCED.has(fs);

/**
 * Wraps the port so EVERY mutation is preceded by the fencing check: a writer that lost its lease
 * gets `LOCK_LOST` and the write does not happen. The lease records themselves are never fenced.
 */
export function fenceFs(fs: StateFs, lock: Lock): StateFs {
  const check: Precommit = Object.assign(() => lock.assertHeld(), {
    fencing: { epoch: () => lock.epoch(), token: lock.token },
  });
  /** Early fail, then the same check again inside the adapter right before the visible step. */
  const guard = async <T>(path: string, op: (pre?: Precommit) => Promise<T>): Promise<T> => {
    if (isLeasePath(path)) return op();
    await check();
    return op(check);
  };
  const fenced: StateFs = {
    read: (p) => fs.read(p),
    list: (d) => fs.list(d),
    writeAtomic: (p, d) => guard(p, (pre) => fs.writeAtomic(p, d, pre)),
    createExclusive: (p, d) => guard(p, (pre) => fs.createExclusive(p, d, pre)),
    rename: (a, b) => guard(a, (pre) => fs.rename(a, b, pre)),
    remove: (p) => guard(p, (pre) => fs.remove(p, pre)),
  };
  FENCED.add(fenced);
  return fenced;
}

/** True only when the adapter enforces cross-key atomic fencing on the visible mutation itself. */
export const hasAtomicCrossKeyFencing = (fs: StateFs): boolean => fs.atomicCrossKeyFencing === true;

/** Fails closed when a caller requires full storage-level cross-key atomic fencing. */
export function assertAtomicCrossKeyFencing(fs: StateFs): void {
  if (!hasAtomicCrossKeyFencing(fs)) {
    throw new StateError(
      'FENCING_UNSUPPORTED',
      'adapter lacks cross-key atomic fencing between precommit and visible mutation',
    );
  }
}

export interface SerializationPolicyResult {
  allowed: boolean;
  reason?: 'fencing-requires-serialized-runner';
}

/**
 * Central F49 fail-closed policy: adapters without `atomicCrossKeyFencing` require explicit
 * runner serialization (`BYETEVINN_STATE_SERIALIZED=1`) for real persisting writes.
 * Note: `BYETEVINN_STATE_SERIALIZED=1` is an operational declaration (e.g. workflow concurrency +
 * timeout), NOT a storage-level multi-key transactional guarantee.
 * Emergency withdrawal (`emergencyWithdrawal: true`) is never blocked by missing serialization env.
 */
export function checkStateSerializationPolicy(
  fs: StateFs,
  env: Readonly<Record<string, string | undefined>>,
  opts: { persisting: boolean; emergencyWithdrawal?: boolean },
): SerializationPolicyResult {
  if (!opts.persisting || opts.emergencyWithdrawal) return { allowed: true };
  if (hasAtomicCrossKeyFencing(fs) || env['BYETEVINN_STATE_SERIALIZED'] === '1') {
    return { allowed: true };
  }
  return { allowed: false, reason: 'fencing-requires-serialized-runner' };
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
