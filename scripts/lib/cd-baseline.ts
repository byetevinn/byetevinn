import { type DeploymentBaselineResult, type DeploymentRecord } from './cd-eligibility.ts';
import {
  fetchPaginated,
  getPackageVersionAtSha,
  ghJsonResult,
  gitOut,
  type ApiGetFn,
  type ApiResult,
  type GhJobApi,
  type GhWorkflowRunApi,
} from './cd-github.ts';

const ALLOWED_DEPLOY_CREATORS = new Set(['github-actions[bot]', 'byetevinn']);
const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;

function fetchPaginatedRuns(
  endpointBase: string,
  apiGet: ApiGetFn = ghJsonResult,
  maxPages = 10,
): ApiResult<GhWorkflowRunApi[]> {
  const all: GhWorkflowRunApi[] = [];
  const sep = endpointBase.includes('?') ? '&' : '?';
  for (let page = 1; page <= maxPages; page++) {
    const res = apiGet<{ workflow_runs: GhWorkflowRunApi[] }>(
      `${endpointBase}${sep}per_page=100&page=${page}`,
    );
    if (!res.ok) return res;
    all.push(...res.data.workflow_runs);
    if (res.data.workflow_runs.length < 100) return { ok: true, data: all };
  }
  return {
    ok: false,
    error: `runs pagination limit exceeded (${maxPages} pages) for ${endpointBase}`,
  };
}

function isVerifiedPagesPublishJob(deployJob: GhJobApi | undefined): boolean {
  if (!deployJob || deployJob.status !== 'completed') return false;
  if (deployJob.conclusion === 'success') return true;
  // If `actions/deploy-pages` succeeded and only a post-deploy smoke step failed, Pages still serves this SHA.
  return (deployJob.steps ?? []).some(
    (s) => s.name.startsWith('Run actions/deploy-pages') && s.conclusion === 'success',
  );
}

/**
 * Resolves the newest served `github-pages` deployment fail-closed.
 * Never skips or falls back to an older baseline if a served deployment lacks proof.
 */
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
      mainTipSha ? gitOut(['merge-base', '--is-ancestor', sha, mainTipSha]) !== null : false);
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
    if (!SHA_RE.test(d.sha) || ZERO_SHA.test(d.sha)) {
      return { ok: false, error: `deployment ${d.id} has invalid SHA: ${d.sha}` };
    }

    const statusesRes = apiGet<Array<{ state: string }>>(
      `repos/${repo}/deployments/${d.id}/statuses?per_page=20`,
    );
    if (!statusesRes.ok) {
      return { ok: false, error: `deployment ${d.id} status error: ${statusesRes.error}` };
    }
    const latestStatus = statusesRes.data[0]?.state ?? null;
    const wasServed =
      latestStatus === 'success' ||
      (latestStatus === 'inactive' && statusesRes.data.some((s) => s.state === 'success'));
    if (!wasServed) continue;

    const creatorLogin = d.creator?.login ?? null;
    if (!creatorLogin || !ALLOWED_DEPLOY_CREATORS.has(creatorLogin)) {
      return {
        ok: false,
        error: `served deployment ${d.id} has untrusted creator: ${creatorLogin ?? 'missing'}`,
      };
    }

    const runsRes = fetchPaginatedRuns(`repos/${repo}/actions/runs?head_sha=${d.sha}`, apiGet);
    if (!runsRes.ok) {
      return { ok: false, error: `deployment ${d.id} runs error: ${runsRes.error}` };
    }

    let verifiedDeployRun = false;
    for (const r of runsRes.data) {
      if (
        r.path !== '.github/workflows/deploy-pages.yml' ||
        r.head_sha !== d.sha ||
        r.status !== 'completed'
      ) {
        continue;
      }
      const jobsRes = apiGet<{ jobs: GhJobApi[] }>(
        `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=20`,
      );
      if (!jobsRes.ok) {
        return { ok: false, error: `deployment ${d.id} jobs error: ${jobsRes.error}` };
      }
      if (isVerifiedPagesPublishJob(jobsRes.data.jobs.find((j) => j.name === 'deploy'))) {
        verifiedDeployRun = true;
        break;
      }
    }
    if (!verifiedDeployRun) {
      return {
        ok: false,
        error: `served deployment ${d.id} (${d.sha}) lacks verifiable deploy-pages workflow proof`,
      };
    }
    if (!isOnMain(d.sha)) {
      return {
        ok: false,
        error: `served deployment ${d.id} (${d.sha}) is not an ancestor of protected main`,
      };
    }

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
