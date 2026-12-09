import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createMemoryEtagStore, type EtagStore } from '@byetevinn/github-client';
import { discoverInventory, type InventoryEntry } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { StateFs } from '@byetevinn/storage';
import type { Collector } from '../types.js';

export const ETAG_CACHE_SCHEMA_VERSION = 2;
const ETAG_CACHE_PATH = 'cache/etags.json';
const PUSHED_MARGIN_MS = 5 * 60_000;

const EtagCacheSchema = z.object({
  schemaVersion: z.literal(ETAG_CACHE_SCHEMA_VERSION),
  version: z.string(),
  authHash: z.string(),
  purpose: z.enum(['public', 'local-only']),
  entries: z.array(
    z.tuple([
      z.string(),
      z.object({ etag: z.string(), data: z.unknown(), updatedAtMs: z.number().optional() }),
    ]),
  ),
});

/** Only persist ETags for bounded, non-content metadata endpoints; never commit lists, diffs, or search. */
export function isPersistableEtagKey(key: string): boolean {
  const path = key.split('?', 1)[0] ?? '';
  return path === '/user/repos' || /^\/repos\/[^/]+\/[^/]+\/languages$/.test(path);
}

/** Canonical hash of authorization state so any scope/revocation change invalidates caches immediately. */
export function authFingerprint(auth: unknown): string {
  return createHash('sha256').update(JSON.stringify(auth)).digest('hex').slice(0, 16);
}

/** Loads persisted ETags only when schemaVersion, methodology version, authHash, and purpose match. */
export async function loadPersistedEtagStore(
  fs: StateFs,
  version: string,
  authHash: string,
  purpose: 'public' | 'local-only',
  now: () => number = Date.now,
): Promise<EtagStore> {
  const raw = await fs.read(ETAG_CACHE_PATH);
  if (raw === null) return createMemoryEtagStore([], { now });
  try {
    const parsed = EtagCacheSchema.parse(JSON.parse(raw));
    if (parsed.version !== version || parsed.authHash !== authHash || parsed.purpose !== purpose) {
      return createMemoryEtagStore([], { now });
    }
    const entries: Array<[string, { etag: string; data: unknown; updatedAtMs?: number }]> =
      parsed.entries
        .filter(([k]) => isPersistableEtagKey(k))
        .map(([k, v]) => [
          k,
          v.updatedAtMs === undefined
            ? { etag: v.etag, data: v.data }
            : { etag: v.etag, data: v.data, updatedAtMs: v.updatedAtMs },
        ]);
    return createMemoryEtagStore(entries, { now });
  } catch {
    return createMemoryEtagStore([], { now });
  }
}

/** Atomically persists bounded, minimized ETag entries under the held state lock. */
export async function savePersistedEtagStore(
  fs: StateFs,
  store: EtagStore,
  version: string,
  authHash: string,
  purpose: 'public' | 'local-only',
): Promise<void> {
  const entries = (store.entries?.() ?? []).filter(([k]) => isPersistableEtagKey(k));
  await fs.writeAtomic(
    ETAG_CACHE_PATH,
    JSON.stringify({
      schemaVersion: ETAG_CACHE_SCHEMA_VERSION,
      version,
      authHash,
      purpose,
      entries,
    }),
  );
}

/**
 * Discovers repository inventory scoped by authorization. Always revalidates via `/user/repos`
 * (using persisted ETag 304 when unchanged) so `pushedAt`, visibility, ownership, and revocations
 * are never stale across runs.
 */
export async function resolveInventory(
  client: GithubClient,
  login: string,
  collect: readonly string[],
  baselines: Record<string, { ownerLogin: string }>,
): Promise<InventoryEntry[]> {
  const hasNonOwnerRepo = collect.some(
    (k) => k.startsWith('repo:') && baselines[k]?.ownerLogin !== login,
  );
  const affiliation = hasNonOwnerRepo ? 'owner,collaborator,organization_member' : 'owner';
  return discoverInventory(client, { affiliation });
}

/**
 * In incremental `sync` mode, skips `github-commits` when `repo.pushedAt` is strictly older than
 * `window.from - 5m` (which already includes the 48h overlap), avoiding redundant REST calls on idle repos.
 */
export function skipIdleSyncCommits(
  inner: Collector,
  pushedAtOf: (sourceId: string) => string | null | undefined,
): Collector {
  return {
    ...inner,
    async collect(req) {
      if (req.cursor === null) {
        const pushedAt = pushedAtOf(req.sourceId);
        const pushedMs = pushedAt ? Date.parse(pushedAt) : Number.NaN;
        const fromMs = Date.parse(req.window.from);
        if (
          Number.isFinite(pushedMs) &&
          Number.isFinite(fromMs) &&
          pushedMs + PUSHED_MARGIN_MS < fromMs
        ) {
          return { events: [], remove: [], cursor: null, gaps: [] };
        }
      }
      return inner.collect(req);
    },
  };
}
