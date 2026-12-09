import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { StateFs, Store } from '@byetevinn/storage';
import { z } from 'zod';
import { fetchCommitFiles } from '../collectors/github/commits.js';
import { splitName } from '../collectors/github/common.js';
import {
  CODE_FILTER_VERSION,
  codeStats,
  verifyCodeStatsInvariants,
} from '../collectors/github/filters.js';
import type { GitFallback } from '../collectors/github/git-fallback.js';
import type { Budget } from '../collectors/types.js';

const QUEUE_PATH = 'indexes/code-enrichment.json';
const BACKOFF_BASE_MS = 60_000;
const MAX_ATTEMPTS = 4;

const GapEntrySchema = z.object({
  reason: z.string().min(1),
  attempts: z.number().int().min(1),
  nextRetryAt: z.string(),
  updatedAt: z.string(),
});

const QueueSchema = z.object({
  version: z.literal(1),
  filterVersion: z.string(),
  methodologyVersion: z.string(),
  gaps: z.record(z.string(), GapEntrySchema),
});

export type CodeEnrichmentQueue = z.infer<typeof QueueSchema>;

export interface CodeEnrichmentOptions {
  store: Store;
  fs: StateFs;
  methodologyVersion: string;
  nowIso: string;
  gitFallback?: GitFallback;
  client?: GithubClient;
  budget?: Budget;
  signal?: AbortSignal;
  /** Maps `sourceId` (e.g. `repo:123`) or `sha` to `owner/repo` when known privately. */
  resolveRepoFullName?: (ev: NormalizedEvent) => Promise<string | undefined>;
  /** Optional local repo key for `gitFallback.stats(localKey, sha)`. */
  resolveLocalKey?: (ev: NormalizedEvent) => string | undefined;
  maxPerRun?: number;
  reserveBudget?: number;
  batchSize?: number;
}

export interface CodeEnrichmentSummary {
  scannedCommits: number;
  alreadyCf2: number;
  eligiblePending: number;
  enrichedLocal: number;
  enrichedApi: number;
  skippedMerge: number;
  gapsRecorded: number;
  remainingPending: number;
  apiCalls: number;
  stoppedByBudget: boolean;
}

export function isEligibleForCodeEnrichment(ev: NormalizedEvent): boolean {
  if (ev.kind !== 'commit.authored') return false;
  if (ev.sourceId.startsWith('repo:')) return true;
  return (
    ev.sourceClass === 'own-personal' ||
    ev.sourceClass === 'org-authorized' ||
    ev.sourceClass === 'third-party-public'
  );
}

export function needsCf2Enrichment(ev: NormalizedEvent, methodologyVersion: string): boolean {
  if (!ev.code) return true;
  return (
    ev.code.filterVersion !== CODE_FILTER_VERSION ||
    ev.code.methodologyVersion !== methodologyVersion
  );
}

function shaFromEvent(ev: NormalizedEvent): string | null {
  const parts = ev.id.split(':');
  const sha = parts[parts.length - 1] ?? '';
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

async function loadQueue(fs: StateFs, methodologyVersion: string): Promise<CodeEnrichmentQueue> {
  const raw = await fs.read(QUEUE_PATH);
  if (!raw) {
    return {
      version: 1,
      filterVersion: CODE_FILTER_VERSION,
      methodologyVersion,
      gaps: {},
    };
  }
  const parsed = QueueSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    return {
      version: 1,
      filterVersion: CODE_FILTER_VERSION,
      methodologyVersion,
      gaps: {},
    };
  }
  return parsed.data;
}

function recordGap(
  queue: CodeEnrichmentQueue,
  sha: string,
  reason: string,
  nowMs: number,
  nowIso: string,
  permanent = false,
): void {
  const prev = queue.gaps[sha];
  const attempts = permanent ? MAX_ATTEMPTS : (prev?.attempts ?? 0) + 1;
  const delay = BACKOFF_BASE_MS * Math.pow(2, Math.min(attempts - 1, 5));
  queue.gaps[sha] = {
    reason,
    attempts,
    nextRetryAt: new Date(nowMs + delay).toISOString(),
    updatedAt: nowIso,
  };
}

/**
 * Incrementally enriches stored eligible `commit.authored` events to `cf2` via `Store`/`StateFs`:
 * reuses verified local Git diffs first, completes selectively via GitHub API within budget,
 * never mixes `cf1` as `cf2`, and persists durable retry/backoff state.
 */
export async function enrichStoredCommitCodeStats(
  opts: CodeEnrichmentOptions,
): Promise<CodeEnrichmentSummary> {
  const nowMs = Date.parse(opts.nowIso);
  const maxPerRun = opts.maxPerRun ?? Number.MAX_SAFE_INTEGER;
  const reserve = opts.reserveBudget ?? 10;
  const batchSize = opts.batchSize ?? 100;
  const queue = await loadQueue(opts.fs, opts.methodologyVersion);

  const allEvents = await opts.store.loadEvents();
  const allCommits = allEvents.filter((ev): ev is NormalizedEvent => ev.kind === 'commit.authored');

  let alreadyCf2 = 0;
  const pending: NormalizedEvent[] = [];
  for (const ev of allCommits) {
    if (!isEligibleForCodeEnrichment(ev)) continue;
    if (!needsCf2Enrichment(ev, opts.methodologyVersion)) {
      alreadyCf2++;
      continue;
    }
    pending.push(ev);
  }

  let enrichedLocal = 0;
  let enrichedApi = 0;
  let skippedMerge = 0;
  let gapsRecorded = 0;
  let apiCalls = 0;
  let stoppedByBudget = false;
  let processed = 0;
  let batch: NormalizedEvent[] = [];

  const flush = async () => {
    if (batch.length === 0 && !stoppedByBudget && gapsRecorded === 0) return;
    await opts.store.commit({
      events: batch,
      auxFiles: [{ path: QUEUE_PATH, data: JSON.stringify(queue, null, 2) }],
    });
    batch = [];
  };

  for (const ev of pending) {
    if (processed >= maxPerRun) break;
    const sha = shaFromEvent(ev);
    if (!sha) continue;

    const existingGap = queue.gaps[sha];
    if (existingGap) {
      if (existingGap.attempts >= MAX_ATTEMPTS) continue;
      if (Date.parse(existingGap.nextRetryAt) > nowMs) continue;
    }

    let resolvedCode: NormalizedEvent['code'] | undefined;
    if (opts.gitFallback) {
      const localKey = opts.resolveLocalKey ? opts.resolveLocalKey(ev) : ev.sourceId;
      if (localKey) {
        const files = await opts.gitFallback.stats(localKey, sha);
        if (files) {
          const stats = { ...codeStats(files), methodologyVersion: opts.methodologyVersion };
          if (verifyCodeStatsInvariants(stats)) {
            resolvedCode = stats;
            enrichedLocal++;
          }
        }
      }
    }

    if (!resolvedCode && opts.client && opts.resolveRepoFullName) {
      if (opts.budget && opts.budget.remaining() <= reserve) {
        stoppedByBudget = true;
        break;
      }
      const fullName = await opts.resolveRepoFullName(ev);
      const parts = splitName(fullName);
      if (parts) {
        apiCalls++;
        try {
          const api = await fetchCommitFiles(opts.client, parts[0], parts[1], sha, opts.signal);
          if (api.kind === 'ok') {
            const stats = { ...codeStats(api.files), methodologyVersion: opts.methodologyVersion };
            if (verifyCodeStatsInvariants(stats)) {
              resolvedCode = stats;
              enrichedApi++;
            }
          } else if (api.kind === 'merge') {
            recordGap(queue, sha, 'merge-commit-excluded', nowMs, opts.nowIso, true);
            skippedMerge++;
            gapsRecorded++;
            processed++;
            continue;
          } else {
            recordGap(
              queue,
              sha,
              api.kind === 'truncated' ? 'diff-truncated' : 'diff-unavailable',
              nowMs,
              opts.nowIso,
            );
            gapsRecorded++;
            processed++;
            continue;
          }
        } catch (e) {
          if (
            e instanceof GithubError &&
            (e.kind === 'budget-exhausted' || e.kind === 'rate-limited')
          ) {
            stoppedByBudget = true;
            break;
          }
          recordGap(queue, sha, 'api-error', nowMs, opts.nowIso);
          gapsRecorded++;
          processed++;
          continue;
        }
      } else {
        recordGap(queue, sha, 'repo-unresolved', nowMs, opts.nowIso);
        gapsRecorded++;
        processed++;
        continue;
      }
    }

    if (resolvedCode) {
      delete queue.gaps[sha];
      batch.push({ ...ev, code: resolvedCode });
      processed++;
      if (batch.length >= batchSize) await flush();
    }
  }

  await flush();
  const remainingPending = pending.length - enrichedLocal - enrichedApi - skippedMerge;

  return {
    scannedCommits: allCommits.length,
    alreadyCf2,
    eligiblePending: pending.length,
    enrichedLocal,
    enrichedApi,
    skippedMerge,
    gapsRecorded,
    remainingPending: Math.max(0, remainingPending),
    apiCalls,
    stoppedByBudget,
  };
}
