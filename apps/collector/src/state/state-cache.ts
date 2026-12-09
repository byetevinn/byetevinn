import { createHash } from 'node:crypto';
import {
  daysOf,
  fullAggregate,
  incrementalAggregate,
  selectDisclosable,
  spDay,
  parseEvents,
  type AggregateOptions,
  type DayState,
  type EventLike,
} from '@byetevinn/metrics';
import {
  canonical,
  createMemoryFs,
  StateError,
  stateFiles,
  ymOf,
  type Delta,
  type StateFs,
  type Store,
  type StoredEvent,
} from '@byetevinn/storage';
import type { Authorization } from '../collectors/types.js';
import type { SourceClassPolicy } from '../collectors/github/account-classify.js';
import { accountEventFilter, syncSourceQuarantine } from './source-policy.js';
export { accountEventFilter };
import {
  CODE_FILTER_REVISION,
  CODE_FILTER_VERSION,
  isCurrentCf2Code,
} from '../collectors/github/filters.js';
import { QUEUE_PATH, QueueSchema } from '../pipeline/code-enrichment-queue.js';

const CACHE = 'indexes/day-state.json';
const LAYOUT = 3;

async function loadExcludedMergeShas(fs: StateFs): Promise<{ shas: Set<string>; hash: string }> {
  const raw = await fs.read(QUEUE_PATH);
  if (raw === null) return { shas: new Set(), hash: 'none' };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new StateError('STATE_CORRUPT', 'code-enrichment queue unreadable');
  }
  const parsed = QueueSchema.safeParse(json);
  if (!parsed.success) {
    throw new StateError('STATE_CORRUPT', 'code-enrichment queue schema/version incompatible');
  }
  const shas = new Set(
    Object.entries(parsed.data.gaps)
      .filter(([, e]) => e.status === 'merge-excluded')
      .map(([sha]) => sha.toLowerCase()),
  );
  const hash = createHash('sha256')
    .update(canonical([...shas].sort()))
    .digest('hex');
  return { shas, hash };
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
  codeFilterRevision?: string;
  mergeExcludedHash?: string;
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
  aggregateOpts?: AggregateOptions,
  mergeExcludedHash = 'none',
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
    cache.codeFilterRevision === CODE_FILTER_REVISION &&
    cache.mergeExcludedHash === mergeExcludedHash &&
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
      state = incrementalAggregate(
        state,
        days,
        (ds) => all.filter((e) => daysOf(e).some((d) => ds.has(d))),
        aggregateOpts,
      );
    }
  } else {
    state = fullAggregate(
      toEvents(await store.loadEvents(), disclosed, eventFilter),
      aggregateOpts,
    );
    rebuilt = true;
  }
  const next: Cache = {
    layout: LAYOUT,
    generation: store.manifest().generation,
    methodologyVersion,
    codeFilterRevision: CODE_FILTER_REVISION,
    mergeExcludedHash,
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
    synthetic?: boolean;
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
  const { shas: excludedMergeShas, hash: mergeExcludedHash } = await loadExcludedMergeShas(fs);
  const aggregateOpts: AggregateOptions = {
    excludedMergeShas,
    ...(cfg.synthetic
      ? {}
      : {
          codeFilterVersion: CODE_FILTER_VERSION,
          codeFilterRevision: CODE_FILTER_REVISION,
          methodologyVersion: cfg.methodologyVersion,
        }),
  };
  const { state, rebuilt } = await loadDayState(
    fs,
    store,
    cfg.authorization.disclose,
    fingerprint,
    cfg.methodologyVersion,
    baseGeneration,
    deltas,
    filter,
    aggregateOpts,
    mergeExcludedHash,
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
  const shaOf = (id: string): string => (id.split(':').pop() ?? '').toLowerCase();
  const codeEvents = disclosable
    .filter(
      (e) =>
        e.kind === 'commit.authored' &&
        !excludedMergeShas.has(shaOf(e.id)) &&
        (cfg.synthetic ? e.code !== undefined : isCurrentCf2Code(e.code, cfg.methodologyVersion)),
    )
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
