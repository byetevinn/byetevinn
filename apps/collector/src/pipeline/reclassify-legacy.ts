import {
  EventSchema,
  type NormalizedEvent,
  type SourceClass,
  type SourceResolutionProof,
} from '@byetevinn/collection';
import { canonical, type Store } from '@byetevinn/storage';
import { z } from 'zod';
import { consolidateIntoStore } from './consolidate.js';

const PROGRESS_PATH = 'indexes/reclassify-progress.json';

const ProgressSchema = z
  .object({
    version: z.literal(1),
    completedPartitions: z.array(z.string()),
    updatedAt: z.string(),
  })
  .strict();

export interface ProvenanceProbeResult {
  sourceClass: Exclude<SourceClass, 'unknown'>;
  sourceRef?: string;
  authorized: boolean;
  reason: string;
}

export type ProvenanceProbe = (event: NormalizedEvent) => Promise<ProvenanceProbeResult | null>;

export interface ReclassifyOptions {
  store: Store;
  probe: ProvenanceProbe;
  nowIso: string;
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
  skipped: number;
  completedPartitions: string[];
  pausedByLimit: boolean;
}

async function readProgress(store: Store): Promise<Set<string>> {
  const raw = await store.fs.read(PROGRESS_PATH);
  if (!raw) return new Set();
  try {
    const parsed = ProgressSchema.safeParse(JSON.parse(raw));
    return parsed.success ? new Set(parsed.data.completedPartitions) : new Set();
  } catch {
    return new Set();
  }
}

function isCandidate(e: NormalizedEvent): boolean {
  if (!e.sourceId.startsWith('account:')) return false;
  return e.sourceClass === 'third-party' || e.sourceClass === 'unknown';
}

function isValidPromotion(res: ProvenanceProbeResult | null): res is ProvenanceProbeResult {
  if (!res || !res.authorized) return false;
  if (res.sourceClass === 'third-party') return false;
  if (
    (res.sourceClass === 'org-authorized' || res.sourceClass === 'third-party-public') &&
    !res.sourceRef
  ) {
    return false;
  }
  return true;
}

/**
 * Targeted, resumable, idempotent historical reclassification over persisted events.
 * Never alters event IDs, `occurredAt`, `tombstones`, `code` stats, or collector checkpoints;
 * leaves unauthorized, unknown, and private third-party events fail-closed.
 */
export async function reclassifyPersistedEvents(
  opts: ReclassifyOptions,
): Promise<ReclassifyReport> {
  const { store, probe, nowIso, fromYm, toYm, dryRun = false } = opts;
  const maxProbes = opts.maxProbes ?? Number.POSITIVE_INFINITY;
  const completed = await readProgress(store);
  const partitions = Object.keys(store.manifest().partitions)
    .filter((ym) => (!fromYm || ym >= fromYm) && (!toYm || ym <= toYm))
    .sort();

  let probed = 0;
  let reclassified = 0;
  let keptRestricted = 0;
  let skipped = 0;
  let pausedByLimit = false;

  for (const ym of partitions) {
    if (completed.has(ym)) continue;
    const rawEvents = await store.loadEvents({ fromYm: ym, toYm: ym });
    const events = rawEvents.map((e) => EventSchema.parse(e));
    const incoming: NormalizedEvent[] = [];
    const resolvedConflicts = new Map<string, SourceResolutionProof>();
    let partitionComplete = true;

    for (const ev of events) {
      if (!isCandidate(ev)) {
        skipped++;
        continue;
      }
      if (probed >= maxProbes) {
        partitionComplete = false;
        pausedByLimit = true;
        break;
      }
      probed++;
      const res = await probe(ev);
      if (!isValidPromotion(res)) {
        keptRestricted++;
        continue;
      }
      const nextEv: NormalizedEvent = {
        ...ev,
        sourceClass: res.sourceClass,
        ...(res.sourceRef !== undefined && { sourceRef: res.sourceRef }),
      };
      incoming.push(nextEv);
      resolvedConflicts.set(ev.id, {
        sourceClass: res.sourceClass,
        ...(res.sourceRef !== undefined && { sourceRef: res.sourceRef }),
        authorized: true,
        reason: res.reason,
        resolvedAt: nowIso,
      });
    }

    if (!dryRun && incoming.length > 0) {
      const result = await consolidateIntoStore(store, incoming, { resolvedConflicts });
      reclassified += result.plan.updated + result.plan.enriched;
    } else if (dryRun) {
      reclassified += incoming.length;
    }

    if (partitionComplete) {
      completed.add(ym);
      if (!dryRun) {
        await store.commit({
          auxFiles: [
            {
              path: PROGRESS_PATH,
              data: canonical({
                version: 1,
                completedPartitions: [...completed].sort(),
                updatedAt: nowIso,
              }),
            },
          ],
        });
      }
    }
    if (pausedByLimit) break;
  }

  return {
    probed,
    reclassified,
    keptRestricted,
    skipped,
    completedPartitions: [...completed].sort(),
    pausedByLimit,
  };
}
