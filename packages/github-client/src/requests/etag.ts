export interface EtagEntry {
  etag: string;
  data: unknown;
}

/** In-memory by default; callers may inject a persistent store (private state only). */
export interface EtagStore {
  get(key: string): EtagEntry | undefined;
  set(key: string, entry: EtagEntry): void;
}

export function createMemoryEtagStore(): EtagStore {
  const map = new Map<string, EtagEntry>();
  return { get: (k) => map.get(k), set: (k, v) => void map.set(k, v) };
}

export function etagKey(url: string, params: Record<string, unknown> | undefined): string {
  const sorted = Object.entries(params ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return `${url}?${JSON.stringify(sorted)}`;
}
