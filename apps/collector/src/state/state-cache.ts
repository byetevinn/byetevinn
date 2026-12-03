import { createHash } from 'node:crypto';
import {
  daysOf,
  fullAggregate,
  incrementalAggregate,
  selectDisclosable,
  parseEvents,
  type DayState,
  type EventLike,
} from '@byetevinn/metrics';
import {
  canonical,
  createMemoryFs,
  stateFiles,
  ymOf,
  type Delta,
  type StateFs,
  type Store,
  type StoredEvent,
} from '@byetevinn/storage';
import type { Authorization } from '../collectors/types.js';

const CACHE = 'indexes/day-state.json';
const LAYOUT = 2;

/** Private digest of the disclosure allowlist: the list itself never reaches the public dataset. */
export const authFingerprint = (a: Authorization, authorized: boolean): string =>
  createHash('sha256')
    .update(JSON.stringify([[...a.collect].sort(), [...a.disclose].sort(), authorized]))
    .digest('hex');

interface Cache {
  /** Bucket layout version: a cache written by older code is rebuilt, never reused. */
  layout: number;
  generation: number;
  methodologyVersion: string;
  fingerprint: string;
  days: Array<[string, unknown]>;
}

const toEvents = (xs: readonly StoredEvent[], disclosed: ReadonlySet<string>): EventLike[] =>
  selectDisclosable(parseEvents([...xs]), disclosed);

/** Months (UTC) whose partitions can hold events of the given SP days (a SP day spans two UTC days). */
function monthsFor(days: ReadonlySet<string>): { fromYm: string; toYm: string } | null {
  if (days.size === 0) return null;
  const sorted = [...days].sort();
  const pad = (d: string, n: number): string =>
    new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString();
  return { fromYm: ymOf(pad(sorted[0]!, -1)), toYm: ymOf(pad(sorted.at(-1)!, 2)) };
}

/**
 * Day buckets of DISCLOSABLE events only. Reuses the cached state when it is exactly one commit
 * sequence behind (`baseGeneration`) and applies just the delta; otherwise rebuilds from the store.
 */
export async function loadDayState(
  fs: StateFs,
  store: Store,
  disclosed: ReadonlySet<string>,
  fingerprint: string,
  methodologyVersion: string,
  baseGeneration: number,
  delta: readonly Delta[],
): Promise<{ state: DayState; rebuilt: boolean }> {
  const raw = await fs.read(CACHE);
  let cache: Cache | null = null;
  try {
    cache = raw === null ? null : (JSON.parse(raw) as Cache);
  } catch {
    cache = null;
  }
  const valid =
    cache !== null &&
    cache.layout === LAYOUT &&
    cache.generation === baseGeneration &&
    cache.methodologyVersion === methodologyVersion &&
    cache.fingerprint === fingerprint;
  let state: DayState;
  let rebuilt = false;
  if (valid && cache) {
    state = new Map(cache.days as Array<[string, never]>);
    const before = toEvents(
      delta.flatMap((d) => (d.before ? [d.before] : [])),
      disclosed,
    );
    const after = toEvents(
      delta.flatMap((d) => (d.after ? [d.after] : [])),
      disclosed,
    );
    const days = new Set<string>();
    [...before, ...after].forEach((e) => daysOf(e).forEach((d) => days.add(d)));
    const range = monthsFor(days);
    if (range) {
      const all = toEvents(await store.loadEvents(range), disclosed);
      state = incrementalAggregate(state, days, (ds) =>
        all.filter((e) => daysOf(e).some((d) => ds.has(d))),
      );
    }
  } else {
    state = fullAggregate(toEvents(await store.loadEvents(), disclosed));
    rebuilt = true;
  }
  const next: Cache = {
    layout: LAYOUT,
    generation: store.manifest().generation,
    methodologyVersion,
    fingerprint,
    days: [...state.entries()],
  };
  await fs.writeAtomic(CACHE, canonical(next));
  return { state, rebuilt };
}

/** Clones state, caches, and publication artifacts into an isolated memory filesystem for dry-run. */
export async function cloneToMemory(from: StateFs): Promise<StateFs> {
  const mem = createMemoryFs();
  for (const f of [
    ...(await stateFiles(from)),
    'indexes/day-state.json',
    'indexes/languages.json',
    'published/approved.json',
    'published/hashes.json',
    'published/init.json',
  ]) {
    const d = await from.read(f);
    if (d !== null) await mem.writeAtomic(f, d);
  }
  return mem;
}
