import { z } from 'zod';
import type { StateFs } from '../filesystem/fs.js';
import { stateFiles } from '../maintenance/backup.js';
import { acquireLock, fenceFs, type Lock } from '../transactions/lock.js';
import { migrateManifest } from '../maintenance/migrate.js';
import {
  applyToPartition,
  loadPartition,
  partitionPath,
  safeJson,
  serialize,
  ymOf,
  type ApplyStats,
  type Delta,
} from './partitions.js';
import { commitFiles, recover, sha256, type TxnFiles } from '../transactions/txn.js';
import {
  CheckpointSchema,
  CoverageEntrySchema,
  ManifestSchema,
  StateError,
  STORAGE_SCHEMA_VERSION,
  StoredEventSchema,
  type Checkpoint,
  type CoverageEntry,
  type Manifest,
  type StoredEvent,
} from './types.js';

export interface Changes {
  events?: unknown[];
  remove?: Array<{ id: string; occurredAt: string }>;
  checkpoints?: unknown[];
  coverage?: unknown[];
  /** Auxiliary durable files (e.g. `indexes/consolidation-conflicts.json`) committed in the same txn. */
  auxFiles?: Array<{ path: string; data: string | null }>;
}

export interface CommitResult extends ApplyStats {
  generation: number;
  changedPartitions: string[];
  /** Added, updated and removed events (before/after) for selective recomputation. */
  delta: Delta[];
}

export interface Store {
  /** The state filesystem FENCED by this store's lease: a writer that lost it cannot write. */
  readonly fs: StateFs;
  manifest(): Manifest;
  loadEvents(range?: { fromYm?: string; toYm?: string }): Promise<StoredEvent[]>;
  /** Stored versions of the given events (by id, within the partition of `occurredAt`). */
  lookup(refs: Array<{ id: string; occurredAt: string }>): Promise<Map<string, StoredEvent>>;
  loadCheckpoint(collector: string, sourceId: string): Promise<Checkpoint | null>;
  loadCoverage(collector: string): Promise<CoverageEntry[]>;
  /** Re-reads the manifest after an out-of-band commit (retention, restore). */
  reload(): Promise<void>;
  /** One atomic commit: events, tombstones, checkpoints and coverage become visible together. */
  commit(changes: Changes): Promise<CommitResult>;
  close(): Promise<void>;
}

export interface OpenOptions {
  owner: string;
  methodologyVersion: string;
  /** Business clock (timestamps recorded in the state). */
  now?: () => number;
  /** Lease clock; defaults to `now`. Use real time in production, never a constant run timestamp. */
  leaseNow?: () => number;
  leaseMs?: number;
}

const checkpointPath = (collector: string, sourceId: string): string =>
  `checkpoints/${collector.replace(/[^a-z0-9-]/gi, '_')}/${sha256(sourceId).slice(0, 24)}.json`;
const coveragePath = (collector: string): string =>
  `coverage/${collector.replace(/[^a-z0-9-]/gi, '_')}.json`;

function parseAll<T>(schema: z.ZodType<T>, items: unknown[] | undefined, what: string): T[] {
  return (items ?? []).map((i) => {
    const r = schema.safeParse(i);
    if (!r.success) throw new StateError('INVALID_INPUT', `${what} rejected`);
    return r.data;
  });
}

async function readManifest(fs: StateFs): Promise<Manifest | null> {
  const raw = await fs.read('manifest.json');
  if (raw === null) {
    const stray = (await stateFiles(fs)).filter((f) => f !== 'manifest.json');
    if (stray.length > 0)
      throw new StateError('STATE_CORRUPT', 'manifest missing but state present');
    return null;
  }
  const { manifest } = migrateManifest(safeJson(raw));
  const parsed = ManifestSchema.safeParse(manifest);
  if (!parsed.success) throw new StateError('MANIFEST_INVALID');
  return parsed.data;
}

export async function openStore(rawFs: StateFs, options: OpenOptions): Promise<Store> {
  const now = options.now ?? Date.now;
  const lock: Lock = await acquireLock(
    rawFs,
    options.owner,
    options.leaseNow ?? now,
    options.leaseMs,
  );
  const fs = fenceFs(rawFs, lock);
  try {
    await recover(fs);
    let manifest =
      (await readManifest(fs)) ??
      ({
        schemaVersion: STORAGE_SCHEMA_VERSION,
        methodologyVersion: options.methodologyVersion,
        generation: 0,
        updatedAt: new Date(now()).toISOString(),
        partitions: {},
        retainedFrom: null,
      } satisfies Manifest);
    return buildStore(
      fs,
      lock,
      now,
      (m) => void (manifest = m),
      () => manifest,
      options,
    );
  } catch (e) {
    await lock.release();
    throw e;
  }
}

function buildStore(
  fs: StateFs,
  lock: Lock,
  now: () => number,
  set: (m: Manifest) => void,
  get: () => Manifest,
  options: OpenOptions,
): Store {
  return {
    fs,
    manifest: get,
    async loadEvents(range) {
      const out: StoredEvent[] = [];
      for (const ym of Object.keys(get().partitions).sort()) {
        if ((range?.fromYm && ym < range.fromYm) || (range?.toYm && ym > range.toYm)) continue;
        out.push(...(await loadPartition(fs, get(), ym)).events);
      }
      return out;
    },
    async lookup(refs) {
      const out = new Map<string, StoredEvent>();
      const byYm = group(refs.map((r) => [ymOf(r.occurredAt), r.id] as const));
      for (const [ym, ids] of byYm) {
        if (!get().partitions[ym]) continue;
        const wanted = new Set(ids);
        for (const e of (await loadPartition(fs, get(), ym)).events)
          if (wanted.has(e.id)) out.set(e.id, e);
      }
      return out;
    },
    async loadCheckpoint(collector, sourceId) {
      const raw = await fs.read(checkpointPath(collector, sourceId));
      if (raw === null) return null;
      const parsed = CheckpointSchema.safeParse(safeJson(raw));
      if (!parsed.success) throw new StateError('STATE_CORRUPT', 'checkpoint invalid');
      return parsed.data;
    },
    async reload() {
      const m = await readManifest(fs);
      if (m) set(m);
    },
    loadCoverage: (collector) => readCoverage(fs, collector),
    async commit(changes) {
      const nowIso = new Date(now()).toISOString();
      const events = parseAll(StoredEventSchema, changes.events, 'event');
      const checkpoints = parseAll(CheckpointSchema, changes.checkpoints, 'checkpoint');
      const coverage = parseAll(CoverageEntrySchema, changes.coverage, 'coverage');
      const stats: ApplyStats = { added: 0, updated: 0, unchanged: 0, removed: 0, stale: 0 };
      const manifest = get();
      const upByYm = group(events.map((e) => [ymOf(e.occurredAt), e] as const));
      const rmByYm = group((changes.remove ?? []).map((r) => [ymOf(r.occurredAt), r.id] as const));
      const files: TxnFiles = [];
      const delta: Delta[] = [];
      const partitions = { ...manifest.partitions };
      const changed: string[] = [];
      for (const ym of new Set([...upByYm.keys(), ...rmByYm.keys()])) {
        const before = await loadPartition(fs, manifest, ym);
        const next = applyToPartition(
          before,
          upByYm.get(ym) ?? [],
          rmByYm.get(ym) ?? [],
          nowIso,
          stats,
          delta,
        );
        const data = serialize(next);
        if (manifest.partitions[ym] && sha256(data) === manifest.partitions[ym]!.sha256) continue;
        if (
          !manifest.partitions[ym] &&
          next.events.length === 0 &&
          Object.keys(next.tombstones).length === 0
        )
          continue;
        files.push([partitionPath(ym), data]);
        partitions[ym] = {
          sha256: sha256(data),
          count: next.events.length,
          generation: manifest.generation + 1,
        };
        changed.push(ym);
      }
      for (const cp of checkpoints)
        files.push([checkpointPath(cp.collector, cp.sourceId), JSON.stringify(cp)]);
      for (const collector of new Set(coverage.map((c) => c.collector))) {
        const history = [
          ...(await readCoverage(fs, collector)),
          ...coverage.filter((c) => c.collector === collector),
        ];
        files.push([coveragePath(collector), JSON.stringify(history.slice(-200))]);
      }
      for (const aux of changes.auxFiles ?? []) files.push([aux.path, aux.data]);
      if (files.length === 0)
        return { ...stats, generation: manifest.generation, changedPartitions: [], delta };
      const next: Manifest = {
        ...manifest,
        methodologyVersion: options.methodologyVersion,
        generation: manifest.generation + 1,
        updatedAt: nowIso,
        partitions,
      };
      files.push(['manifest.json', JSON.stringify(next)]);
      await commitFiles(fs, files);
      set(next);
      return { ...stats, generation: next.generation, changedPartitions: changed.sort(), delta };
    },
    close: () => lock.release(),
  };
}

async function readCoverage(fs: StateFs, collector: string): Promise<CoverageEntry[]> {
  const raw = await fs.read(coveragePath(collector));
  if (raw === null) return [];
  const parsed = z.array(CoverageEntrySchema).safeParse(safeJson(raw));
  if (!parsed.success) throw new StateError('STATE_CORRUPT', 'coverage invalid');
  return parsed.data;
}

function group<K, V>(pairs: ReadonlyArray<readonly [K, V]>): Map<K, V[]> {
  const m = new Map<K, V[]>();
  for (const [k, v] of pairs) m.set(k, [...(m.get(k) ?? []), v]);
  return m;
}
