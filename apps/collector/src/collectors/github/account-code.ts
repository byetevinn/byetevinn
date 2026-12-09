import type { NormalizedEvent } from '@byetevinn/collection';
import { GithubError, type GithubClient } from '@byetevinn/github-client';
import type { CollectRequest } from '../types.js';
import { splitName } from './common.js';
import { fetchCommitFiles } from './commits.js';
import { CODE_FILTER_VERSION, codeStats } from './filters.js';
import type { GitFallback } from './git-fallback.js';

export interface CommitCodeEnrichOptions {
  methodologyVersion: string;
  maxPerRun?: number;
  counter?: { count: number } | undefined;
  gitFallback?: GitFallback;
}

/**
 * Bounded per-run code-stats enrichment for eligible `account:` commits.
 * Reuses `prev.code` only when `filterVersion` and `methodologyVersion` match, tries local Git
 * fallback when configured, and falls back to bounded API commit detail (skipping merge commits).
 */
export async function enrichCode(
  client: GithubClient,
  item: { sha: string; repository?: { full_name: string } | undefined },
  sourceClass: NormalizedEvent['sourceClass'],
  prev: NormalizedEvent | undefined,
  opts: { enrichCodeStats?: CommitCodeEnrichOptions | undefined },
  req: Pick<CollectRequest, 'budget' | 'signal'>,
  counter: { count: number },
): Promise<NormalizedEvent['code'] | undefined> {
  const enrich = opts.enrichCodeStats;
  if (
    prev?.code !== undefined &&
    prev.code.filterVersion === CODE_FILTER_VERSION &&
    (!enrich || prev.code.methodologyVersion === enrich.methodologyVersion)
  ) {
    return prev.code;
  }
  const max = enrich?.maxPerRun ?? 15;
  const repoFullName = item.repository?.full_name;
  if (!enrich || !repoFullName || sourceClass === 'third-party' || sourceClass === 'unknown') {
    return prev?.code;
  }
  if (enrich.gitFallback) {
    const localFiles = await enrich.gitFallback.stats(repoFullName, item.sha);
    if (localFiles) {
      return { ...codeStats(localFiles), methodologyVersion: enrich.methodologyVersion };
    }
  }
  if (counter.count >= max || req.budget.remaining() <= 10) return prev?.code;
  const parts = splitName(repoFullName);
  if (!parts) return prev?.code;
  counter.count++;
  try {
    const api = await fetchCommitFiles(client, parts[0], parts[1], item.sha, req.signal);
    if (api.kind === 'merge') return undefined;
    return api.kind === 'ok'
      ? { ...codeStats(api.files), methodologyVersion: enrich.methodologyVersion }
      : prev?.code;
  } catch (e) {
    if (e instanceof GithubError && e.kind === 'budget-exhausted') return prev?.code;
    throw e;
  }
}
