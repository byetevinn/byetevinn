import type { StateFs } from './fs.js';

/**
 * Contract for a durable remote object store (e.g. a private repository). Only conditional writes
 * are required of the backend: `put` with `ifVersion: null` must create only when absent, and with a
 * version string must replace only that version; both return `'conflict'` otherwise. Nothing here
 * talks to a real service: a concrete backend needs maintainer authorization and credentials.
 */
export interface ObjectStore {
  get(key: string): Promise<{ data: string; version: string } | null>;
  put(key: string, data: string, opts: { ifVersion?: string | null }): Promise<string | 'conflict'>;
  delete(key: string): Promise<void>;
  /** All keys under the prefix (full keys). */
  list(prefix: string): Promise<string[]>;
}

/** Maps the state filesystem port onto an object store (rename = copy then delete). `createExclusive` is the backend's conditional create, so the lease is a real compare-and-swap here too. */
export function createRemoteFs(store: ObjectStore): StateFs {
  return {
    atomicCrossKeyFencing: false,
    read: async (path) => (await store.get(path))?.data ?? null,
    async writeAtomic(path, data, precommit) {
      for (let i = 0; i < 5; i++) {
        const cur = await store.get(path);
        await precommit?.();
        const r = await store.put(path, data, { ifVersion: cur?.version ?? null });
        if (r !== 'conflict') return;
      }
      throw new Error('remote write conflict');
    },
    async createExclusive(path, data, precommit) {
      await precommit?.();
      return (await store.put(path, data, { ifVersion: null })) !== 'conflict';
    },
    // Not atomic on a remote store (copy then delete); every visible step is fenced on its own.
    async rename(from, to, precommit) {
      const src = await store.get(from);
      if (!src) throw new Error('ENOENT');
      await precommit?.();
      await store.delete(to);
      await precommit?.();
      await store.put(to, src.data, { ifVersion: null });
      await precommit?.();
      await store.delete(from);
    },
    async remove(path, precommit) {
      for (const key of await store.list(path))
        if (key === path || key.startsWith(`${path}/`)) {
          await precommit?.();
          await store.delete(key);
        }
    },
    async list(dir) {
      const prefix = dir === '' ? '' : `${dir}/`;
      return [
        ...new Set(
          (await store.list(prefix))
            .filter((k) => k.startsWith(prefix))
            .map((k) => k.slice(prefix.length).split('/')[0]!),
        ),
      ];
    },
  };
}

/** In-memory backend with real compare-and-swap semantics, for tests and local validation. */
export function createMemoryObjectStore(): ObjectStore & {
  objects: Map<string, { data: string; version: number }>;
} {
  const objects = new Map<string, { data: string; version: number }>();
  let counter = 0;
  return {
    objects,
    get: async (k) => {
      const o = objects.get(k);
      return o ? { data: o.data, version: String(o.version) } : null;
    },
    put: async (k, data, { ifVersion }) => {
      const cur = objects.get(k);
      if (ifVersion === null && cur) return 'conflict';
      if (typeof ifVersion === 'string' && String(cur?.version) !== ifVersion) return 'conflict';
      const version = ++counter;
      objects.set(k, { data, version });
      return String(version);
    },
    delete: async (k) => void objects.delete(k),
    list: async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix)),
  };
}
