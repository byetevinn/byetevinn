import { execFileSync } from 'node:child_process';
import { type PublishedReleaseRecord, type PublishedReleasesResult } from './cd-eligibility.ts';
import { isGenuineFullRun, type MainWorkflowRunSnapshot } from './ci-checkpoint.ts';

export interface GhReleaseApi {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  target_commitish?: string | null;
}

export interface GhWorkflowRunApi {
  id: number;
  run_attempt: number;
  path: string;
  head_sha: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
}

export interface GhJobApi {
  name: string;
  status: string;
  conclusion: string | null;
  steps?: Array<{ name: string; conclusion: string | null }>;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };
export type ApiGetFn = <T>(endpoint: string) => ApiResult<T>;

export function gitOut(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function ghJsonResult<T>(endpoint: string): ApiResult<T> {
  if (!process.env['GH_TOKEN']) return { ok: false, error: 'GH_TOKEN missing' };
  try {
    const out = execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, data: JSON.parse(out) as T };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `gh api ${endpoint} failed: ${msg.slice(0, 160)}` };
  }
}

export function toReleaseRecord(r: GhReleaseApi | null): PublishedReleaseRecord | null {
  if (!r) return null;
  return {
    tagName: r.tag_name,
    draft: r.draft,
    prerelease: r.prerelease,
    publishedAt: r.published_at,
    targetCommitish: r.target_commitish ?? null,
  };
}

export function fetchPaginated<T>(
  endpointBase: string,
  apiGet: ApiGetFn = ghJsonResult,
  maxPages = 10,
): ApiResult<T[]> {
  const all: T[] = [];
  const sep = endpointBase.includes('?') ? '&' : '?';
  for (let page = 1; page <= maxPages; page++) {
    const res = apiGet<T[]>(`${endpointBase}${sep}per_page=100&page=${page}`);
    if (!res.ok) return res;
    all.push(...res.data);
    if (res.data.length < 100) return { ok: true, data: all };
  }
  return { ok: false, error: `pagination limit exceeded (${maxPages} pages) for ${endpointBase}` };
}

export function fetchPublishedReleases(
  repo: string,
  apiGet: ApiGetFn = ghJsonResult,
): PublishedReleasesResult {
  const paged = fetchPaginated<GhReleaseApi>(`repos/${repo}/releases`, apiGet);
  if (!paged.ok) return paged;
  const releases = paged.data
    .map(toReleaseRecord)
    .filter((r): r is PublishedReleaseRecord => r !== null);
  return { ok: true, releases };
}

export function getPackageVersionAtSha(
  repo: string,
  sha: string,
  apiGet: ApiGetFn = ghJsonResult,
): string | null {
  const raw = gitOut(['show', `${sha}:package.json`]);
  if (raw) {
    try {
      const v = (JSON.parse(raw) as { version?: unknown }).version;
      if (typeof v === 'string' && v.trim()) return v.trim();
    } catch {
      return null;
    }
  }
  const contentRes = apiGet<{ content?: string }>(`repos/${repo}/contents/package.json?ref=${sha}`);
  if (!contentRes.ok || !contentRes.data.content) return null;
  try {
    const decoded = Buffer.from(contentRes.data.content, 'base64').toString('utf8');
    const v = (JSON.parse(decoded) as { version?: unknown }).version;
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export function findGenuineFullCiForTarget(
  repo: string,
  targetSha: string,
  targetTreeSha: string,
  apiGet: ApiGetFn = ghJsonResult,
): { id: number; attempt: number; headSha: string; treeMatchesTarget: boolean } | null {
  const direct = apiGet<{ workflow_runs: GhWorkflowRunApi[] }>(
    `repos/${repo}/actions/runs?head_sha=${targetSha}&branch=main&per_page=15`,
  );
  const fallback = apiGet<{ workflow_runs: GhWorkflowRunApi[] }>(
    `repos/${repo}/actions/runs?branch=main&per_page=25`,
  );
  const seen = new Set<number>();
  const list = [
    ...(direct.ok ? direct.data.workflow_runs : []),
    ...(fallback.ok ? fallback.data.workflow_runs : []),
  ];

  for (const r of list) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (
      r.path !== '.github/workflows/ci.yml' ||
      r.head_branch !== 'main' ||
      r.status !== 'completed' ||
      r.conclusion !== 'success'
    ) {
      continue;
    }
    const shaMatches = r.head_sha === targetSha;
    const treeSha = targetTreeSha ? gitOut(['rev-parse', `${r.head_sha}^{tree}`]) : null;
    const treeMatches = Boolean(targetTreeSha && treeSha === targetTreeSha);
    if (!shaMatches && !treeMatches) continue;

    const jobsResp = apiGet<{ jobs: GhJobApi[] }>(
      `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=20`,
    );
    if (!jobsResp.ok) continue;
    const snapshot: MainWorkflowRunSnapshot = {
      id: r.id,
      attempt: r.run_attempt || 1,
      path: r.path,
      headSha: r.head_sha,
      headBranch: r.head_branch,
      event: r.event,
      status: r.status,
      conclusion: r.conclusion,
      jobs: jobsResp.data.jobs.map((j) => ({
        name: j.name,
        status: j.status,
        conclusion: j.conclusion,
        stepsExecuted: (j.steps ?? []).filter((s) => s.conclusion === 'success').map((s) => s.name),
      })),
    };
    if (isGenuineFullRun(snapshot)) {
      return {
        id: r.id,
        attempt: r.run_attempt || 1,
        headSha: r.head_sha,
        treeMatchesTarget: treeMatches,
      };
    }
  }
  return null;
}
