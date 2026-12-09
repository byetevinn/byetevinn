import { execFileSync } from 'node:child_process';
import {
  type DeploymentBaselineResult,
  type DeploymentRecord,
  type PublishedReleaseRecord,
  type PublishedReleasesResult,
} from './cd-eligibility.ts';
import { isGenuineFullRun, type MainWorkflowRunSnapshot } from './ci-checkpoint.ts';

export interface GhReleaseApi {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  target_commitish?: string | null;
}

interface GhWorkflowRunApi {
  id: number;
  run_attempt: number;
  path: string;
  head_sha: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
}

interface GhJobApi {
  name: string;
  status: string;
  conclusion: string | null;
  steps?: Array<{ name: string; conclusion: string | null }>;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string };
export type ApiGetFn = <T>(endpoint: string) => ApiResult<T>;

const ALLOWED_DEPLOY_CREATORS = new Set(['github-actions[bot]', 'byetevinn']);
const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;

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

export function fetchLastSuccessfulDeployment(
  repo: string,
  mainTipSha: string,
  deps: {
    apiGet?: ApiGetFn;
    isOnMain?: (sha: string) => boolean;
    getVersion?: (sha: string) => string | null;
  } = {},
): DeploymentBaselineResult {
  const apiGet = deps.apiGet ?? ghJsonResult;
  const isOnMain =
    deps.isOnMain ??
    ((sha: string) =>
      mainTipSha ? gitOut(['merge-base', '--is-ancestor', sha, mainTipSha]) !== null : true);
  const getVersion =
    deps.getVersion ?? ((sha: string) => getPackageVersionAtSha(repo, sha, apiGet));

  type RawDeploy = {
    id: number;
    sha: string;
    environment: string;
    created_at: string;
    creator?: { login?: string } | null;
  };
  const paged = fetchPaginated<RawDeploy>(
    `repos/${repo}/deployments?environment=github-pages`,
    apiGet,
  );
  if (!paged.ok) return paged;

  for (const d of paged.data) {
    if (d.environment !== 'github-pages') continue;
    if (!SHA_RE.test(d.sha) || ZERO_SHA.test(d.sha)) continue;

    const statusesRes = apiGet<Array<{ state: string }>>(
      `repos/${repo}/deployments/${d.id}/statuses?per_page=5`,
    );
    if (!statusesRes.ok)
      return { ok: false, error: `deployment ${d.id} status error: ${statusesRes.error}` };
    const latestStatus = statusesRes.data[0]?.state ?? null;
    if (latestStatus !== 'success') continue;

    const creatorLogin = d.creator?.login ?? null;
    if (!creatorLogin || !ALLOWED_DEPLOY_CREATORS.has(creatorLogin)) continue;

    const runsRes = apiGet<{ workflow_runs: GhWorkflowRunApi[] }>(
      `repos/${repo}/actions/runs?head_sha=${d.sha}&per_page=30`,
    );
    if (!runsRes.ok) return { ok: false, error: `deployment ${d.id} runs error: ${runsRes.error}` };

    let verifiedDeployRun = false;
    for (const r of runsRes.data.workflow_runs) {
      if (
        r.path !== '.github/workflows/deploy-pages.yml' ||
        r.head_sha !== d.sha ||
        r.status !== 'completed' ||
        r.conclusion !== 'success'
      ) {
        continue;
      }
      const jobsRes = apiGet<{ jobs: GhJobApi[] }>(
        `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=10`,
      );
      if (!jobsRes.ok)
        return { ok: false, error: `deployment ${d.id} jobs error: ${jobsRes.error}` };
      const deployJob = jobsRes.data.jobs.find((j) => j.name === 'deploy');
      if (deployJob?.status === 'completed' && deployJob.conclusion === 'success') {
        verifiedDeployRun = true;
        break;
      }
    }
    if (!verifiedDeployRun || !isOnMain(d.sha)) continue;

    const version = getVersion(d.sha);
    if (!version) {
      return {
        ok: false,
        error: `cannot resolve package.json version for verified deployment ${d.id} (${d.sha})`,
      };
    }
    const deployment: DeploymentRecord = {
      id: d.id,
      sha: d.sha,
      version,
      environment: d.environment,
      latestStatus,
      creatorLogin,
      verifiedDeployRun: true,
      createdAt: d.created_at,
    };
    return { ok: true, deployment };
  }

  return { ok: true, deployment: null };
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
