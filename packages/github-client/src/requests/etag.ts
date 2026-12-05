export interface EtagEntry {
  etag: string;
  data: unknown;
}

/** In-memory by default; callers may inject a persistent store (private state only). */
export interface EtagStore {
  get(key: string): EtagEntry | undefined;
  set(key: string, entry: EtagEntry): void;
  entries?: () => Array<[string, EtagEntry]>;
}

export function createMemoryEtagStore(
  initial: ReadonlyArray<readonly [string, EtagEntry]> = [],
  maxEntries = 500,
): EtagStore {
  const map = new Map<string, EtagEntry>(initial);
  return {
    get: (k) => map.get(k),
    set(k, v) {
      if (map.has(k)) map.delete(k);
      else if (map.size >= maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest !== undefined) map.delete(oldest);
      }
      map.set(k, v);
    },
    entries: () => [...map.entries()],
  };
}

export function etagKey(url: string, params: Record<string, unknown> | undefined): string {
  const sorted = Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return `${url}?${JSON.stringify(sorted)}`;
}
