import { createHash } from 'node:crypto';
import { z } from 'zod';
import { createMemoryEtagStore, type EtagStore } from '@byetevinn/github-client';
import { discoverInventory, type InventoryEntry } from '@byetevinn/collection';
import type { GithubClient } from '@byetevinn/github-client';
import type { StateFs } from '@byetevinn/storage';
import type { Collector } from '../types.js';

export const INVENTORY_TTL_MS = 6 * 3_600_000;
const ETAG_CACHE_PATH = 'cache/etags.json';
const INVENTORY_CACHE_PATH = 'inventory/cache.json';
const PUSHED_MARGIN_MS = 5 * 60_000;

const EtagCacheSchema = z.object({
  version: z.string(),
  authHash: z.string(),
  entries: z.array(z.tuple([z.string(), z.object({ etag: z.string(), data: z.unknown() })])),
});

const InventoryEntrySchema = z.object({
  key: z.string(),
  fullName: z.string(),
  ownerLogin: z.string(),
  ownerKind: z.enum(['personal', 'organization']),
  private: z.boolean(),
  fork: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean(),
  permission: z.enum(['admin', 'write', 'read', 'none', 'unknown']),
  pushedAt: z.string().nullable().optional(),
});

const InventoryCacheSchema = z.object({
  cachedAtMs: z.number(),
  authHash: z.string(),
  affiliation: z.string(),
  entries: z.array(InventoryEntrySchema),
});

/** Canonical hash of authorization state so any scope/revocation change invalidates caches immediately. */
export function authFingerprint(auth: unknown): string {
  return createHash('sha256').update(JSON.stringify(auth)).digest('hex').slice(0, 16);
}

/** Loads persisted ETags only when methodology version and authorization fingerprint match. */
export async function loadPersistedEtagStore(
  fs: StateFs,
  version: string,
  authHash: string,
): Promise<EtagStore> {
  const raw = await fs.read(ETAG_CACHE_PATH);
  if (raw === null) return createMemoryEtagStore();
  try {
    const parsed = EtagCacheSchema.parse(JSON.parse(raw));
    if (parsed.version !== version || parsed.authHash !== authHash) return createMemoryEtagStore();
    return createMemoryEtagStore(parsed.entries);
  } catch {
    return createMemoryEtagStore();
  }
}

/** Atomically persists bounded ETag entries for reuse across runs under the same auth fingerprint. */
export async function savePersistedEtagStore(
  fs: StateFs,
  store: EtagStore,
  version: string,
  authHash: string,
): Promise<void> {
  await fs.writeAtomic(
    ETAG_CACHE_PATH,
    JSON.stringify({ version, authHash, entries: store.entries?.() ?? [] }),
  );
}

/** Returns cached inventory entries within TTL when auth fingerprint and affiliation match. */
export async function loadCachedInventory(
  fs: StateFs,
  nowMs: number,
  authHash: string,
  affiliation: string,
  forceRefresh: boolean,
): Promise<InventoryEntry[] | null> {
  if (forceRefresh) return null;
  const raw = await fs.read(INVENTORY_CACHE_PATH);
  if (raw === null) return null;
  try {
    const parsed = InventoryCacheSchema.parse(JSON.parse(raw));
    if (parsed.authHash !== authHash || parsed.affiliation !== affiliation) return null;
    const age = nowMs - parsed.cachedAtMs;
    if (age < 0 || age >= INVENTORY_TTL_MS) return null;
    return parsed.entries.map(({ pushedAt, ...rest }) => ({
      ...rest,
      ...(pushedAt !== undefined && { pushedAt }),
    }));
  } catch {
    return null;
  }
}

/** Atomically persists discovered inventory with timestamp, auth fingerprint, and affiliation. */
export async function saveCachedInventory(
  fs: StateFs,
  nowMs: number,
  authHash: string,
  affiliation: string,
  entries: InventoryEntry[],
): Promise<void> {
  await fs.writeAtomic(
    INVENTORY_CACHE_PATH,
    JSON.stringify({ cachedAtMs: nowMs, authHash, affiliation, entries }),
  );
}

/** Resolves repository inventory via 6h TTL cache or live discovery scoped by authorization. */
export async function resolveInventory(
  fs: StateFs,
  client: GithubClient,
  nowMs: number,
  authHash: string,
  login: string,
  collect: readonly string[],
  baselines: Record<string, { ownerLogin: string }>,
  opts: { dryRun: boolean; forceRefresh: boolean; allowCache: boolean },
): Promise<InventoryEntry[]> {
  const hasNonOwnerRepo = collect.some(
    (k) => k.startsWith('repo:') && baselines[k]?.ownerLogin !== login,
  );
  const affiliation = hasNonOwnerRepo ? 'owner,collaborator,organization_member' : 'owner';
  const cached = opts.allowCache
    ? await loadCachedInventory(fs, nowMs, authHash, affiliation, opts.forceRefresh)
    : null;
  if (cached) return cached;
  const inventory = await discoverInventory(client, { affiliation });
  if (!opts.dryRun && opts.allowCache)
    await saveCachedInventory(fs, nowMs, authHash, affiliation, inventory);
  return inventory;
}

/**
 * In incremental `sync` mode, skips `github-commits` when `repo.pushedAt` is strictly older than
 * `window.from - 5m` (which already includes the 24h overlap), avoiding redundant REST calls on idle repos.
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
