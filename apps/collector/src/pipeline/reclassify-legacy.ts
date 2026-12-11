import { createHash } from 'node:crypto';
import {
  EventSchema,
  type NormalizedEvent,
  type SourceResolutionProof,
} from '@byetevinn/collection';
import { canonical, type Store } from '@byetevinn/storage';
import { z } from 'zod';
import { consolidateIntoStore } from './consolidate.js';

const PROGRESS_PATH = 'indexes/reclassify-progress.json';
const RETRY_BACKOFF_MS = 60_000;

const RetryEntrySchema = z
  .object({
    attempts: z.number().int().min(1),
    reason: z.string(),
    nextRetryAt: z.string(),
  })
  .strict();

const ProgressSchema = z
  .object({
    version: z.literal(2),
    policyHash: z.string(),
    completedPartitions: z.array(z.string()),
    partitionCursors: z.record(z.string(), z.string()),
    denied: z.record(z.string(), z.string()),
    retryable: z.record(z.string(), RetryEntrySchema),
    updatedAt: z.string(),
  })
  .strict();

type ProgressState = z.infer<typeof ProgressSchema>;

export type ProvenanceProbeResult =
  | {
      kind: 'promote';
      sourceClass: 'own-personal' | 'org-authorized' | 'third-party-public';
      sourceRef?: string;
      authorized: true;
      reason: string;
    }
  | { kind: 'restricted'; reason: string }
  | { kind: 'retryable'; reason: string };

export type ProvenanceProbe = (event: NormalizedEvent) => Promise<ProvenanceProbeResult | null>;

export interface ReclassifyOptions {
  store: Store;
  probe: ProvenanceProbe;
  nowIso: string;
  /** Hash/fingerprint of the active authorization & source-class policy. */
  policyHash?: string;
  /** Optional month partition range (`YYYY-MM`). */
  fromYm?: string;
  toYm?: string;
  /** Maximum events probed per run (budget guard for resumable execution). */
  maxProbes?: number;
  dryRun?: boolean;
}

export interface ReclassifyReport {
  probed: number;
  reclassified: number;
  keptRestricted: number;
  retryablePending: number;
  skipped: number;
  completedPartitions: string[];
  pausedByLimit: boolean;
}

const emptyProgress = (policyHash: string, nowIso: string): ProgressState => ({
  version: 2,
  policyHash,
  completedPartitions: [],
  partitionCursors: {},
  denied: {},
  retryable: {},
  updatedAt: nowIso,
});

async function readProgress(
  store: Store,
  policyHash: string,
  nowIso: string,
): Promise<ProgressState> {
  const raw = await store.fs.read(PROGRESS_PATH);
  if (!raw) return emptyProgress(policyHash, nowIso);
  try {
    const parsed = ProgressSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.policyHash !== policyHash) {
      return emptyProgress(policyHash, nowIso);
    }
    return parsed.data;
  } catch {
    return emptyProgress(policyHash, nowIso);
  }
}

export function hashPolicyContext(input: unknown): string {
  return createHash('sha256').update(canonical(input)).digest('hex').slice(0, 16);
}

function isCandidate(e: NormalizedEvent): boolean {
  if (!e.sourceId.startsWith('account:')) return false;
  return e.sourceClass === 'third-party' || e.sourceClass === 'unknown';
}

function normalizeProbeOutcome(res: ProvenanceProbeResult | null): ProvenanceProbeResult {
  if (!res) return { kind: 'retryable', reason: 'missing-evidence' };
  if (res.kind !== 'promote') return res;
  if (!res.authorized) return { kind: 'restricted', reason: 'not-authorized' };
  if (
    (res.sourceClass === 'org-authorized' || res.sourceClass === 'third-party-public') &&
    !res.sourceRef
  ) {
    return { kind: 'restricted', reason: 'missing-source-ref' };
  }
  return res;
}

/**
 * Targeted, resumable, idempotent historical reclassification over persisted events.
 * Uses deterministic per-partition cursors + `denied` + `retryable` + `policyHash` to prevent
 * starvation when leading candidates are restricted, retry transient failures, and re-evaluate on
 * authorization changes without altering IDs, `occurredAt`, `tombstones`, `code` stats, or
 * collector checkpoints.
 */
export async function reclassifyPersistedEvents(
  opts: ReclassifyOptions,
): Promise<ReclassifyReport> {
  const { store, probe, nowIso, fromYm, toYm, dryRun = false } = opts;
  const policyHash = opts.policyHash ?? 'default';
  const maxProbes = opts.maxProbes ?? Number.POSITIVE_INFINITY;
  const progress = await readProgress(store, policyHash, nowIso);
  const completed = new Set(progress.completedPartitions);
  const partitions = Object.keys(store.manifest().partitions)
    .filter((ym) => (!fromYm || ym >= fromYm) && (!toYm || ym <= toYm))
    .sort();

  let probed = 0;
  let reclassified = 0;
  let keptRestricted = 0;
  let skipped = 0;
  let pausedByLimit = false;
  const retryBackoffIso = new Date(Date.parse(nowIso) + RETRY_BACKOFF_MS).toISOString();

  for (const ym of partitions) {
    if (completed.has(ym)) continue;
    const rawEvents = await store.loadEvents({ fromYm: ym, toYm: ym });
    const events = rawEvents
      .map((e) => EventSchema.parse(e))
      .sort((a, b) => a.id.localeCompare(b.id));
    const cursor = progress.partitionCursors[ym] ?? '';
    const incoming: NormalizedEvent[] = [];
    const resolvedConflicts = new Map<string, SourceResolutionProof>();
    let sawPendingRetry = false;
    let partitionComplete = true;

    for (const ev of events) {
      if (!isCandidate(ev)) {
        skipped++;
        continue;
      }
      const retryEntry = progress.retryable[ev.id];
      const isRetryDue = retryEntry !== undefined && nowIso >= retryEntry.nextRetryAt;
      const isAlreadyDecided =
        retryEntry === undefined && (ev.id <= cursor || progress.denied[ev.id] !== undefined);
      if (isAlreadyDecided) {
        skipped++;
        continue;
      }
      if (retryEntry !== undefined && !isRetryDue) {
        sawPendingRetry = true;
        partitionComplete = false;
        continue;
      }
      if (probed >= maxProbes) {
        partitionComplete = false;
        pausedByLimit = true;
        break;
      }

      probed++;
      let outcome: ProvenanceProbeResult;
      try {
        outcome = normalizeProbeOutcome(await probe(ev));
      } catch {
        outcome = { kind: 'retryable', reason: 'probe-error' };
      }

      if (outcome.kind === 'retryable') {
        sawPendingRetry = true;
        partitionComplete = false;
        progress.retryable[ev.id] = {
          attempts: (retryEntry?.attempts ?? 0) + 1,
          reason: outcome.reason,
          nextRetryAt: retryBackoffIso,
        };
        continue;
      }

      delete progress.retryable[ev.id];
      if (!sawPendingRetry && ev.id > (progress.partitionCursors[ym] ?? '')) {
        progress.partitionCursors[ym] = ev.id;
      }

      if (outcome.kind === 'restricted') {
        progress.denied[ev.id] = outcome.reason;
        keptRestricted++;
        continue;
      }

      delete progress.denied[ev.id];
      incoming.push({
        ...ev,
        sourceClass: outcome.sourceClass,
        ...(outcome.sourceRef !== undefined && { sourceRef: outcome.sourceRef }),
      });
      resolvedConflicts.set(ev.id, {
        sourceClass: outcome.sourceClass,
        ...(outcome.sourceRef !== undefined && { sourceRef: outcome.sourceRef }),
        authorized: true,
        reason: outcome.reason,
        resolvedAt: nowIso,
      });
    }

    if (!dryRun && incoming.length > 0) {
      const result = await consolidateIntoStore(store, incoming, { resolvedConflicts });
      reclassified += result.plan.updated + result.plan.enriched;
    } else if (dryRun) {
      reclassified += incoming.length;
    }

    if (partitionComplete && !sawPendingRetry) completed.add(ym);
    if (!dryRun && (probed > 0 || partitionComplete)) {
      progress.completedPartitions = [...completed].sort();
      progress.updatedAt = nowIso;
      await store.commit({
        auxFiles: [{ path: PROGRESS_PATH, data: canonical(progress) }],
      });
    }
    if (pausedByLimit) break;
  }

  return {
    probed,
    reclassified,
    keptRestricted,
    retryablePending: Object.keys(progress.retryable).length,
    skipped,
    completedPartitions: [...completed].sort(),
    pausedByLimit,
  };
}
