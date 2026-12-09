import { StateError, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';
import { CODE_FILTER_REVISION, CODE_FILTER_VERSION } from '../collectors/github/filters.js';

export const QUEUE_PATH = 'indexes/code-enrichment.json';
const BACKOFF_BASE_MS = 60_000;
const MAX_ATTEMPTS = 4;

const GapEntrySchema = z
  .object({
    status: z.enum(['recoverable', 'exhausted', 'merge-excluded']),
    reason: z.string().min(1),
    attempts: z.number().int().min(1),
    nextRetryAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();

export const QueueSchema = z
  .object({
    version: z.literal(2),
    filterVersion: z.literal(CODE_FILTER_VERSION),
    filterRevision: z.string().min(1),
    methodologyVersion: z.string().min(1),
    evidenceRevision: z.string().min(1).optional(),
    gaps: z.record(z.string(), GapEntrySchema),
  })
  .strict();

export type CodeEnrichmentQueue = z.infer<typeof QueueSchema>;

/** Loads durable enrichment queue fail-closed and reopens gaps when rules/evidence change. */
export async function loadEnrichmentQueue(
  fs: StateFs,
  methodologyVersion: string,
  evidenceRevision?: string,
  reopenExhausted = false,
): Promise<{ queue: CodeEnrichmentQueue; reopenedGaps: number; dirty: boolean }> {
  const raw = await fs.read(QUEUE_PATH);
  if (raw === null) {
    return {
      queue: {
        version: 2,
        filterVersion: CODE_FILTER_VERSION,
        filterRevision: CODE_FILTER_REVISION,
        methodologyVersion,
        ...(evidenceRevision && { evidenceRevision }),
        gaps: {},
      },
      reopenedGaps: 0,
      dirty: false,
    };
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new StateError('STATE_CORRUPT', 'code-enrichment queue unreadable');
  }
  const parsed = QueueSchema.safeParse(json);
  if (!parsed.success) {
    throw new StateError('STATE_CORRUPT', 'code-enrichment queue schema/version incompatible');
  }

  const q = parsed.data;
  const rulesChanged =
    q.filterRevision !== CODE_FILTER_REVISION || q.methodologyVersion !== methodologyVersion;
  const evidenceChanged = evidenceRevision !== undefined && q.evidenceRevision !== evidenceRevision;

  let reopenedGaps = 0;
  let dirty = false;
  if (rulesChanged || evidenceChanged || reopenExhausted) {
    for (const [sha, entry] of Object.entries(q.gaps)) {
      if (entry.status === 'merge-excluded' && !evidenceChanged) continue;
      if (entry.status === 'exhausted' || rulesChanged || evidenceChanged) {
        delete q.gaps[sha];
        reopenedGaps++;
        dirty = true;
      }
    }
    q.filterRevision = CODE_FILTER_REVISION;
    q.methodologyVersion = methodologyVersion;
    if (evidenceRevision !== undefined) q.evidenceRevision = evidenceRevision;
    else delete q.evidenceRevision;
    dirty = true;
  }
  return { queue: q, reopenedGaps, dirty };
}

export function recordEnrichmentGap(
  queue: CodeEnrichmentQueue,
  sha: string,
  reason: string,
  nowMs: number,
  nowIso: string,
  permanentMerge = false,
): void {
  if (permanentMerge) {
    queue.gaps[sha] = {
      status: 'merge-excluded',
      reason,
      attempts: 1,
      nextRetryAt: nowIso,
      updatedAt: nowIso,
    };
    return;
  }
  const attempts = (queue.gaps[sha]?.attempts ?? 0) + 1;
  const status = attempts >= MAX_ATTEMPTS ? 'exhausted' : 'recoverable';
  const delay = BACKOFF_BASE_MS * Math.pow(2, Math.min(attempts - 1, 5));
  queue.gaps[sha] = {
    status,
    reason,
    attempts,
    nextRetryAt: new Date(nowMs + delay).toISOString(),
    updatedAt: nowIso,
  };
}
