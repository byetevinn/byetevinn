export interface EtagEntry {
  etag: string;
  data: unknown;
  updatedAtMs?: number;
}

/** In-memory by default; callers may inject a persistent store (private state only). */
export interface EtagStore {
  get(key: string): EtagEntry | undefined;
  set(key: string, entry: EtagEntry): void;
  delete?: (key: string) => void;
  entries?: () => Array<[string, EtagEntry]>;
}

export interface MemoryEtagStoreOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
  maxEntryBytes?: number;
  ttlMs?: number;
  now?: () => number;
}

const DEFAULT_MAX_ENTRIES = 500;
const DEFAULT_MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_ENTRY_BYTES = 256 * 1024;
const DEFAULT_TTL_MS = 24 * 3_600_000;

function byteSize(entry: EtagEntry): number {
  return Buffer.byteLength(JSON.stringify(entry), 'utf8');
}

export function createMemoryEtagStore(
  initial: ReadonlyArray<readonly [string, EtagEntry]> = [],
  maxEntriesOrOpts: number | MemoryEtagStoreOptions = DEFAULT_MAX_ENTRIES,
): EtagStore {
  const opts =
    typeof maxEntriesOrOpts === 'number' ? { maxEntries: maxEntriesOrOpts } : maxEntriesOrOpts;
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const maxTotalBytes = opts.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
  const maxEntryBytes = opts.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES;
  const ttlMs = opts.ttlMs ?? DEFAULT_TTL_MS;
  const now = opts.now ?? Date.now;

  const map = new Map<string, { entry: EtagEntry; bytes: number }>();
  let totalBytes = 0;

  const isExpired = (entry: EtagEntry): boolean => {
    if (entry.updatedAtMs === undefined) return false;
    const age = now() - entry.updatedAtMs;
    return age < 0 || age >= ttlMs;
  };

  const removeKey = (k: string): void => {
    const existing = map.get(k);
    if (!existing) return;
    totalBytes -= existing.bytes;
    map.delete(k);
  };

  const put = (k: string, rawEntry: EtagEntry): void => {
    if (isExpired(rawEntry)) return;
    const entry: EtagEntry =
      rawEntry.updatedAtMs === undefined ? { ...rawEntry, updatedAtMs: now() } : rawEntry;
    const bytes = byteSize(entry);
    if (bytes > maxEntryBytes || bytes > maxTotalBytes) return;
    if (map.has(k)) removeKey(k);
    while (map.size >= maxEntries || totalBytes + bytes > maxTotalBytes) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      removeKey(oldest);
    }
    map.set(k, { entry, bytes });
    totalBytes += bytes;
  };

  for (const [k, v] of initial) put(k, v);

  return {
    get(k) {
      const hit = map.get(k);
      if (!hit) return undefined;
      if (isExpired(hit.entry)) {
        removeKey(k);
        return undefined;
      }
      return hit.entry;
    },
    set: put,
    delete: removeKey,
    entries: () => {
      for (const [k, hit] of map.entries()) {
        if (isExpired(hit.entry)) removeKey(k);
      }
      return [...map.entries()].map(([k, hit]) => [k, hit.entry]);
    },
  };
}

export function etagKey(url: string, params: Record<string, unknown> | undefined): string {
  const sorted = Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return `${url}?${JSON.stringify(sorted)}`;
}
