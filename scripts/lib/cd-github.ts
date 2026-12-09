import { execFileSync } from 'node:child_process';
import {
  selectLastSuccessfulDeployment,
  type DeploymentRecord,
  type PublishedReleaseRecord,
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

export function ghJson<T>(endpoint: string): T | null {
  if (!process.env['GH_TOKEN']) return null;
  try {
    const out = execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(out) as T;
  } catch {
    return null;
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

export function fetchPublishedReleases(repo: string): PublishedReleaseRecord[] {
  const list = ghJson<GhReleaseApi[]>(`repos/${repo}/releases?per_page=30`) ?? [];
  return list.map(toReleaseRecord).filter((r): r is PublishedReleaseRecord => r !== null);
}

export function getPackageVersionAtSha(sha: string): string | null {
  const raw = gitOut(['show', `${sha}:package.json`]);
  if (!raw) return null;
  try {
    const v = (JSON.parse(raw) as { version?: unknown }).version;
    return typeof v === 'string' ? v.trim() : null;
  } catch {
    return null;
  }
}

export function fetchLastSuccessfulDeployment(
  repo: string,
  mainTipSha: string,
): DeploymentRecord | null {
  type RawDeploy = {
    id: number;
    sha: string;
    environment: string;
    created_at: string;
    creator?: { login?: string } | null;
  };
  const rawDeployments =
    ghJson<RawDeploy[]>(`repos/${repo}/deployments?environment=github-pages&per_page=15`) ?? [];

  const records: DeploymentRecord[] = rawDeployments.map((d) => {
    const statuses =
      ghJson<Array<{ state: string }>>(`repos/${repo}/deployments/${d.id}/statuses?per_page=5`) ??
      [];
    const deployRuns = ghJson<{ workflow_runs: GhWorkflowRunApi[] }>(
      `repos/${repo}/actions/runs?head_sha=${d.sha}&per_page=10`,
    );

    const verifiedDeployRun = (deployRuns?.workflow_runs ?? []).some((r) => {
      if (
        r.path !== '.github/workflows/deploy-pages.yml' ||
        r.head_sha !== d.sha ||
        r.status !== 'completed' ||
        r.conclusion !== 'success'
      ) {
        return false;
      }
      const jobs = ghJson<{ jobs: GhJobApi[] }>(
        `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=10`,
      );
      const deployJob = jobs?.jobs.find((j) => j.name === 'deploy');
      return deployJob?.status === 'completed' && deployJob.conclusion === 'success';
    });

    return {
      id: d.id,
      sha: d.sha,
      version: getPackageVersionAtSha(d.sha),
      environment: d.environment,
      latestStatus: statuses[0]?.state ?? null,
      creatorLogin: d.creator?.login ?? null,
      verifiedDeployRun,
      createdAt: d.created_at,
    };
  });

  return selectLastSuccessfulDeployment(records, (sha) =>
    mainTipSha ? gitOut(['merge-base', '--is-ancestor', sha, mainTipSha]) !== null : true,
  );
}

export function findGenuineFullCiForTarget(
  repo: string,
  targetSha: string,
  targetTreeSha: string,
): { id: number; attempt: number; headSha: string; treeMatchesTarget: boolean } | null {
  const direct = ghJson<{ workflow_runs: GhWorkflowRunApi[] }>(
    `repos/${repo}/actions/runs?head_sha=${targetSha}&branch=main&per_page=15`,
  );
  const fallback = ghJson<{ workflow_runs: GhWorkflowRunApi[] }>(
    `repos/${repo}/actions/runs?branch=main&per_page=25`,
  );
  const seen = new Set<number>();

  for (const r of [...(direct?.workflow_runs ?? []), ...(fallback?.workflow_runs ?? [])]) {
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

    const jobsResp = ghJson<{ jobs: GhJobApi[] }>(
      `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=20`,
    );
    const snapshot: MainWorkflowRunSnapshot = {
      id: r.id,
      attempt: r.run_attempt || 1,
      path: r.path,
      headSha: r.head_sha,
      headBranch: r.head_branch,
      event: r.event,
      status: r.status,
      conclusion: r.conclusion,
      jobs: (jobsResp?.jobs ?? []).map((j) => ({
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
