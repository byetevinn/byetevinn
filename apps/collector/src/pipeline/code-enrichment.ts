import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { StateFs, Store } from '@byetevinn/storage';
import { fetchCommitFiles } from '../collectors/github/commits.js';
import { splitName } from '../collectors/github/common.js';
import {
  codeStats,
  isCurrentCf2Code,
  verifyCodeStatsInvariants,
} from '../collectors/github/filters.js';
import type { GitFallback } from '../collectors/github/git-fallback.js';
import type { Budget } from '../collectors/types.js';
import { loadEnrichmentQueue, QUEUE_PATH, recordEnrichmentGap } from './code-enrichment-queue.js';

export type { CodeEnrichmentQueue } from './code-enrichment-queue.js';

export interface CodeEnrichmentOptions {
  store: Store;
  fs: StateFs;
  methodologyVersion: string;
  nowIso: string;
  evidenceRevision?: string;
  reopenExhausted?: boolean;
  gitFallback?: GitFallback;
  client?: GithubClient;
  budget?: Budget;
  signal?: AbortSignal;
  resolveRepoFullName?: (ev: NormalizedEvent) => Promise<string | undefined>;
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
  reopenedGaps: number;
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
  return !isCurrentCf2Code(ev.code, methodologyVersion);
}

function shaFromEvent(ev: NormalizedEvent): string | null {
  const sha = ev.id.split(':').pop() ?? '';
  return /^[0-9a-f]{40}$/i.test(sha) ? sha.toLowerCase() : null;
}

/**
 * Incrementally enriches stored eligible `commit.authored` events to `cf2` via `Store`/`StateFs`.
 */
export async function enrichStoredCommitCodeStats(
  opts: CodeEnrichmentOptions,
): Promise<CodeEnrichmentSummary> {
  const nowMs = Date.parse(opts.nowIso);
  const maxPerRun = opts.maxPerRun ?? Number.MAX_SAFE_INTEGER;
  const reserve = opts.reserveBudget ?? 10;
  const batchSize = opts.batchSize ?? 100;
  const loaded = await loadEnrichmentQueue(
    opts.fs,
    opts.methodologyVersion,
    opts.evidenceRevision,
    opts.reopenExhausted,
  );
  const queue = loaded.queue;
  let queueDirty = loaded.dirty;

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
  let processedInBatch = 0;
  let batch: NormalizedEvent[] = [];

  const flush = async () => {
    if (batch.length === 0 && !queueDirty) return;
    await opts.store.commit({
      events: batch,
      auxFiles: [{ path: QUEUE_PATH, data: JSON.stringify(queue, null, 2) }],
    });
    batch = [];
    queueDirty = false;
    processedInBatch = 0;
  };

  for (const ev of pending) {
    if (processed >= maxPerRun) break;
    const sha = shaFromEvent(ev);
    if (!sha) continue;

    const existingGap = queue.gaps[sha];
    if (existingGap) {
      if (existingGap.status !== 'recoverable') continue;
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
            recordEnrichmentGap(queue, sha, 'merge-commit-excluded', nowMs, opts.nowIso, true);
            queueDirty = true;
            skippedMerge++;
            gapsRecorded++;
            processed++;
            processedInBatch++;
            if (processedInBatch >= batchSize) await flush();
            continue;
          } else {
            recordEnrichmentGap(
              queue,
              sha,
              api.kind === 'truncated' ? 'diff-truncated' : 'diff-unavailable',
              nowMs,
              opts.nowIso,
            );
            queueDirty = true;
            gapsRecorded++;
            processed++;
            processedInBatch++;
            if (processedInBatch >= batchSize) await flush();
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
          recordEnrichmentGap(queue, sha, 'api-error', nowMs, opts.nowIso);
          queueDirty = true;
          gapsRecorded++;
          processed++;
          processedInBatch++;
          if (processedInBatch >= batchSize) await flush();
          continue;
        }
      } else {
        recordEnrichmentGap(queue, sha, 'repo-unresolved', nowMs, opts.nowIso);
        queueDirty = true;
        gapsRecorded++;
        processed++;
        processedInBatch++;
        if (processedInBatch >= batchSize) await flush();
        continue;
      }
    }

    if (resolvedCode) {
      if (queue.gaps[sha]) {
        delete queue.gaps[sha];
        queueDirty = true;
      }
      batch.push({ ...ev, code: resolvedCode });
      processed++;
      processedInBatch++;
      if (batch.length >= batchSize || processedInBatch >= batchSize) await flush();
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
    reopenedGaps: loaded.reopenedGaps,
    gapsRecorded,
    remainingPending: Math.max(0, remainingPending),
    apiCalls,
    stoppedByBudget,
  };
}
