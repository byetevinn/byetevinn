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
import {
  isAccountSourceClassEligible,
  type SourceClassPolicy,
} from '../collectors/github/account-classify.js';

/** Fail-closed filter for `account:*` events in `public` aggregated mode. */
export function accountEventFilter(
  policy: SourceClassPolicy | undefined,
): ((e: EventLike) => boolean) | undefined {
  if (!policy) return undefined;
  return (e) =>
    !e.sourceId.startsWith('account:') ||
    isAccountSourceClassEligible(e.sourceClass, policy, (e as { sourceRef?: string }).sourceRef);
}

const CACHE = 'indexes/day-state.json';
const LAYOUT = 2;

/** Private digest of the disclosure allowlist: the list itself never reaches the public dataset. */
export const authFingerprint = (
  a: Authorization,
  authorized: boolean,
  sourceClassPolicy?: SourceClassPolicy,
): string =>
  createHash('sha256')
    .update(
      JSON.stringify([
        [...a.collect].sort(),
        [...a.disclose].sort(),
        authorized,
        sourceClassPolicy ?? null,
      ]),
    )
    .digest('hex');

interface Cache {
  /** Bucket layout version: a cache written by older code is rebuilt, never reused. */
  layout: number;
  generation: number;
  methodologyVersion: string;
  fingerprint: string;
  days: Array<[string, unknown]>;
}

const toEvents = (
  xs: readonly StoredEvent[],
  disclosed: ReadonlySet<string>,
  eventFilter?: (e: EventLike) => boolean,
): EventLike[] => selectDisclosable(parseEvents([...xs]), disclosed, eventFilter);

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
  eventFilter?: (e: EventLike) => boolean,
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
      eventFilter,
    );
    const after = toEvents(
      delta.flatMap((d) => (d.after ? [d.after] : [])),
      disclosed,
      eventFilter,
    );
    const days = new Set<string>();
    [...before, ...after].forEach((e) => daysOf(e).forEach((d) => days.add(d)));
    const range = monthsFor(days);
    if (range) {
      const all = toEvents(await store.loadEvents(range), disclosed, eventFilter);
      state = incrementalAggregate(state, days, (ds) =>
        all.filter((e) => daysOf(e).some((d) => ds.has(d))),
      );
    }
  } else {
    state = fullAggregate(toEvents(await store.loadEvents(), disclosed, eventFilter));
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

/** Computes fingerprint and loads/rebuilds the disclosable day state for a pipeline run. */
export async function loadPipelineDayState(
  fs: StateFs,
  store: Store,
  cfg: {
    authorization: Authorization;
    authorized: boolean;
    methodologyVersion: string;
    sourceClassPolicy?: SourceClassPolicy;
  },
  baseGeneration: number,
  deltas: readonly Delta[],
): Promise<{
  state: DayState;
  rebuilt: boolean;
  fingerprint: string;
  pendingAccountProvenance: boolean;
}> {
  const fingerprint = authFingerprint(cfg.authorization, cfg.authorized, cfg.sourceClassPolicy);
  const { state, rebuilt } = await loadDayState(
    fs,
    store,
    cfg.authorization.disclose,
    fingerprint,
    cfg.methodologyVersion,
    baseGeneration,
    deltas,
    accountEventFilter(cfg.sourceClassPolicy),
  );
  let pendingAccountProvenance = false;
  if (
    cfg.sourceClassPolicy &&
    [...cfg.authorization.disclose].some((k) => k.startsWith('account:'))
  ) {
    const all = await store.loadEvents();
    pendingAccountProvenance = all.some(
      (e) =>
        typeof e['sourceId'] === 'string' &&
        e['sourceId'].startsWith('account:') &&
        cfg.authorization.disclose.has(e['sourceId']) &&
        (e['sourceClass'] === undefined ||
          (e['sourceClass'] === 'org-authorized' && !e['sourceRef'])),
    );
  }
  return { state, rebuilt, fingerprint, pendingAccountProvenance };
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
