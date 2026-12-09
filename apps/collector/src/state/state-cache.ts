import { createHash } from 'node:crypto';
import {
  daysOf,
  fullAggregate,
  incrementalAggregate,
  selectDisclosable,
  spDay,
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

/** Fail-closed filter for `account:*` and `repo:*` events in `public` aggregated mode. */
export function accountEventFilter(
  policy: SourceClassPolicy | undefined,
): ((e: EventLike) => boolean) | undefined {
  if (!policy) return undefined;
  return (e) => {
    if (e.sourceClass === 'unknown' || e.sourceClass === 'third-party') return false;
    const ref = (e as { sourceRef?: string }).sourceRef;
    if (ref && policy.quarantinedRefs?.includes(ref)) return false;
    return (
      !e.sourceId.startsWith('account:') || isAccountSourceClassEligible(e.sourceClass, policy, ref)
    );
  };
}

const CACHE = 'indexes/day-state.json';
const QUARANTINE = 'indexes/source-quarantine.json';
const LAYOUT = 2;

async function syncSourceQuarantine(fs: StateFs, deltas: readonly Delta[]): Promise<string[]> {
  const raw = await fs.read(QUARANTINE);
  let refs = new Set<string>();
  try {
    const parsed = raw ? (JSON.parse(raw) as { refs?: unknown }) : null;
    if (Array.isArray(parsed?.refs)) {
      refs = new Set(parsed.refs.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    refs = new Set();
  }
  let changed = false;
  for (const d of deltas) {
    const prevRef = typeof d.before?.['sourceRef'] === 'string' ? d.before['sourceRef'] : undefined;
    const prevClass = d.before?.['sourceClass'];
    const nextClass = d.after?.['sourceClass'];
    if (prevClass === 'third-party-public' && nextClass === 'third-party' && prevRef) {
      if (!refs.has(prevRef)) {
        refs.add(prevRef);
        changed = true;
      }
    }
  }
  const sorted = [...refs].sort();
  if (changed) await fs.writeAtomic(QUARANTINE, canonical({ refs: sorted }));
  return sorted;
}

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
  codeEvents: Array<{ id: string; day: string; digest: string }>;
}> {
  const quarantinedRefs = cfg.sourceClassPolicy ? await syncSourceQuarantine(fs, deltas) : [];
  const effectivePolicy = cfg.sourceClassPolicy
    ? { ...cfg.sourceClassPolicy, ...(quarantinedRefs.length > 0 && { quarantinedRefs }) }
    : undefined;
  const fingerprint = authFingerprint(cfg.authorization, cfg.authorized, effectivePolicy);
  const filter = accountEventFilter(effectivePolicy);
  const { state, rebuilt } = await loadDayState(
    fs,
    store,
    cfg.authorization.disclose,
    fingerprint,
    cfg.methodologyVersion,
    baseGeneration,
    deltas,
    filter,
  );
  const all = await store.loadEvents();
  const hasAccountDisclosed = [...cfg.authorization.disclose].some((k) => k.startsWith('account:'));
  const pendingAccountProvenance =
    Boolean(effectivePolicy && hasAccountDisclosed) &&
    all.some(
      (e) =>
        typeof e['sourceId'] === 'string' &&
        e['sourceId'].startsWith('account:') &&
        cfg.authorization.disclose.has(e['sourceId']) &&
        (e['sourceClass'] === undefined ||
          (e['sourceClass'] === 'org-authorized' && !e['sourceRef'])),
    );
  const disclosable = selectDisclosable(parseEvents([...all]), cfg.authorization.disclose, filter);
  const codeEvents = disclosable
    .filter((e) => e.code !== undefined)
    .map((e) => ({
      id: e.id,
      day: spDay(e.occurredAt),
      digest: createHash('sha256').update(canonical(e.code)).digest('hex').slice(0, 16),
    }));
  return { state, rebuilt, fingerprint, pendingAccountProvenance, codeEvents };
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
