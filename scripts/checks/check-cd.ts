import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import {
  evaluateCumulativeCd,
  selectLastSuccessfulDeployment,
  type DeploymentRecord,
} from '../lib/cd-eligibility.ts';
import { listGitChangedPaths } from '../lib/ci-git-diff.ts';

function gitOut(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function ghJson<T>(endpoint: string): T | null {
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

function getGateConclusionForRun(repo: string, runId: number, attempt: number): string {
  const jobs = ghJson<{ jobs: Array<{ name: string; status: string; conclusion: string | null }> }>(
    `repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=20`,
  );
  const gate = jobs?.jobs.find((j) => j.name === 'gate');
  return gate?.status === 'completed' && gate.conclusion ? gate.conclusion : '';
}

const repo = process.env['REPO'] ?? 'byetevinn/byetevinn';
const eventName = process.env['EVENT_NAME'] ?? '';
const targetSha = process.env['TARGET_SHA'] ?? '';
const pagesEnabled = process.env['PAGES_ENABLED'] === 'true';

const mainTipLine = gitOut(['ls-remote', 'origin', 'refs/heads/main']) ?? '';
const mainTipSha = mainTipLine.split(/\s+/)[0] ?? '';

let wrRunId = Number(process.env['WR_RUN_ID'] || '0') || undefined;
let wrAttempt = Number(process.env['WR_ATTEMPT'] || '0') || undefined;
let gateCheckConclusion: string | undefined;
let ciWorkflowConclusion: string | undefined;

if (eventName === 'workflow_run' && wrRunId && wrAttempt) {
  gateCheckConclusion = getGateConclusionForRun(repo, wrRunId, wrAttempt);
} else if (eventName === 'workflow_dispatch' && targetSha) {
  const runs = ghJson<{
    workflow_runs: Array<{
      id: number;
      run_attempt: number;
      path: string;
      head_branch: string;
      status: string;
      conclusion: string | null;
    }>;
  }>(`repos/${repo}/actions/runs?head_sha=${targetSha}&per_page=15`);
  const ciRun = runs?.workflow_runs.find(
    (r) =>
      r.path === '.github/workflows/ci.yml' &&
      r.head_branch === 'main' &&
      r.status === 'completed' &&
      r.conclusion === 'success',
  );
  ciWorkflowConclusion = ciRun?.conclusion ?? '';
  if (ciRun) {
    wrRunId = ciRun.id;
    wrAttempt = ciRun.run_attempt || 1;
    gateCheckConclusion = getGateConclusionForRun(repo, wrRunId, wrAttempt);
  }
}

const rawDeployments =
  ghJson<
    Array<{
      id: number;
      sha: string;
      environment: string;
      created_at: string;
      creator?: { login?: string } | null;
    }>
  >(`repos/${repo}/deployments?environment=github-pages&per_page=15`) ?? [];

const deployments: DeploymentRecord[] = rawDeployments.map((d) => {
  const statuses =
    ghJson<Array<{ state: string }>>(`repos/${repo}/deployments/${d.id}/statuses?per_page=5`) ?? [];
  const deployRuns = ghJson<{
    workflow_runs: Array<{
      id: number;
      run_attempt: number;
      path: string;
      head_branch: string;
      head_sha: string;
      status: string;
      conclusion: string | null;
    }>;
  }>(`repos/${repo}/actions/runs?head_sha=${d.sha}&branch=main&per_page=10`);

  let verifiedDeployRun = false;
  for (const r of deployRuns?.workflow_runs ?? []) {
    if (
      r.path !== '.github/workflows/deploy-pages.yml' ||
      r.head_branch !== 'main' ||
      r.head_sha !== d.sha ||
      r.status !== 'completed' ||
      r.conclusion !== 'success'
    ) {
      continue;
    }
    const jobs = ghJson<{
      jobs: Array<{ name: string; status: string; conclusion: string | null }>;
    }>(`repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=10`);
    const deployJob = jobs?.jobs.find((j) => j.name === 'deploy');
    if (deployJob?.status === 'completed' && deployJob.conclusion === 'success') {
      verifiedDeployRun = true;
      break;
    }
  }
  return {
    id: d.id,
    sha: d.sha,
    environment: d.environment,
    latestStatus: statuses[0]?.state ?? null,
    creatorLogin: d.creator?.login ?? null,
    verifiedDeployRun,
    createdAt: d.created_at,
  };
});

const baseline = selectLastSuccessfulDeployment(
  deployments,
  (sha) => gitOut(['merge-base', '--is-ancestor', sha, targetSha]) !== null,
);

const diffPaths = baseline
  ? listGitChangedPaths('range', { base: baseline.sha, head: targetSha })
  : null;

const commitSubject = gitOut(['log', '-1', '--pretty=%s', targetSha]) ?? '';
const isReleaseTarget = /^chore\(release\):/i.test(commitSubject);

const decision = evaluateCumulativeCd({
  preconditions: {
    pagesEnabled,
    repository: repo,
    eventName,
    targetSha,
    mainTipSha,
    workflowPath: process.env['WR_PATH'] || undefined,
    workflowRunId: wrRunId,
    workflowRunAttempt: wrAttempt,
    workflowRunConclusion: process.env['WR_CONCLUSION'] || undefined,
    workflowRunEvent: process.env['WR_EVENT'] || undefined,
    workflowRunBranch: process.env['WR_BRANCH'] || undefined,
    gateCheckConclusion,
    ciWorkflowConclusion,
  },
  lastSuccessfulSha: baseline?.sha ?? null,
  diffPathsSinceBaseline: diffPaths,
  isReleaseTarget,
});

const ghOut = process.env['GITHUB_OUTPUT'];
if (ghOut) {
  appendFileSync(
    ghOut,
    [
      `eligible=${String(decision.eligible)}`,
      `baseline_sha=${decision.baselineSha ?? ''}`,
      `target_sha=${targetSha}`,
      `ci_run_id=${String(wrRunId ?? '')}`,
      `reason=${decision.reason}`,
    ].join('\n') + '\n',
    'utf8',
  );
}

console.log(JSON.stringify(decision));
if (!decision.ok) {
  console.error(`CD bloqueado: ${decision.reason}`);
  process.exit(1);
}
