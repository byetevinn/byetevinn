import { canonical } from './canon.js';
import type { StateFs } from '../filesystem/fs.js';
import { sha256 } from '../transactions/txn.js';
import {
  PartitionSchema,
  StateError,
  STORAGE_SCHEMA_VERSION,
  type Manifest,
  type Partition,
  type StoredEvent,
} from './types.js';

export const ymOf = (occurredAt: string): string => occurredAt.slice(0, 7);
export const partitionPath = (ym: string): string =>
  `events/${ym.slice(0, 4)}/${ym.slice(5, 7)}.json`;
export const emptyPartition = (): Partition => ({
  schemaVersion: STORAGE_SCHEMA_VERSION,
  events: [],
  tombstones: {},
});

export const serialize = (p: Partition): string =>
  canonical({
    ...p,
    events: [...p.events].sort(
      (a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id),
    ),
  });

/** Loads one partition and checks it against the manifest (hash and count). Missing = empty. */
export async function loadPartition(
  fs: StateFs,
  manifest: Manifest,
  ym: string,
): Promise<Partition> {
  const meta = manifest.partitions[ym];
  const raw = await fs.read(partitionPath(ym));
  if (raw === null) {
    if (meta) throw new StateError('INTEGRITY', `partition ${ym} missing`);
    return emptyPartition();
  }
  if (!meta || sha256(raw) !== meta.sha256)
    throw new StateError('INTEGRITY', `partition ${ym} does not match manifest`);
  const parsed = PartitionSchema.safeParse(safeJson(raw));
  if (!parsed.success) throw new StateError('STATE_CORRUPT', `partition ${ym} invalid`);
  if (parsed.data.events.length !== meta.count)
    throw new StateError('INTEGRITY', `partition ${ym} count mismatch`);
  return parsed.data;
}

export function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

/** What a commit changed, so callers can recompute only what is affected. */
export interface Delta {
  before: StoredEvent | null;
  after: StoredEvent | null;
}

export interface ApplyStats {
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  stale: number;
}

/** Idempotent upsert: newest `updatedAt` wins, tombstones block stale resurrection. */
export function applyToPartition(
  part: Partition,
  upserts: StoredEvent[],
  removals: string[],
  nowIso: string,
  stats: ApplyStats,
  delta: Delta[] = [],
): Partition {
  const byId = new Map(part.events.map((e) => [e.id, e]));
  const tombstones = { ...part.tombstones };
  for (const id of removals) {
    const gone = byId.get(id);
    if (byId.delete(id)) {
      stats.removed++;
      delta.push({ before: gone ?? null, after: null });
    }
    tombstones[id] = nowIso;
  }
  for (const e of upserts) {
    const dead = tombstones[e.id];
    if (dead !== undefined && e.updatedAt <= dead) {
      stats.stale++;
      continue;
    }
    if (dead !== undefined) delete tombstones[e.id];
    const prev = byId.get(e.id);
    if (!prev) {
      byId.set(e.id, e);
      stats.added++;
      delta.push({ before: null, after: e });
    } else if (prev.updatedAt > e.updatedAt) stats.stale++;
    else if (canonical(prev) === canonical(e)) stats.unchanged++;
    else {
      byId.set(e.id, e);
      stats.updated++;
      delta.push({ before: prev, after: e });
    }
  }
  return { ...part, events: [...byId.values()], tombstones };
}
