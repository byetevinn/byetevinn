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

const repo = process.env['REPO'] ?? 'byetevinn/byetevinn';
const eventName = process.env['EVENT_NAME'] ?? '';
const targetSha = process.env['TARGET_SHA'] ?? '';
const pagesEnabled = process.env['PAGES_ENABLED'] === 'true';

const mainTipLine = gitOut(['ls-remote', 'origin', 'refs/heads/main']) ?? '';
const mainTipSha = mainTipLine.split(/\s+/)[0] ?? '';

let gateCheckConclusion: string | undefined;
let ciWorkflowConclusion: string | undefined;
if (eventName === 'workflow_dispatch' && targetSha) {
  const checks = ghJson<{
    check_runs: Array<{ name: string; conclusion: string | null }>;
  }>(`repos/${repo}/commits/${targetSha}/check-runs`);
  gateCheckConclusion = checks?.check_runs.find((c) => c.name === 'gate')?.conclusion ?? '';

  const runs = ghJson<{
    workflow_runs: Array<{ path: string; status: string; conclusion: string | null }>;
  }>(`repos/${repo}/actions/runs?head_sha=${targetSha}&per_page=10`);
  ciWorkflowConclusion =
    runs?.workflow_runs.find(
      (r) => r.path === '.github/workflows/ci.yml' && r.status === 'completed',
    )?.conclusion ?? '';
}

const rawDeployments =
  ghJson<Array<{ id: number; sha: string; environment: string; created_at: string }>>(
    `repos/${repo}/deployments?environment=github-pages&per_page=15`,
  ) ?? [];

const deployments: DeploymentRecord[] = rawDeployments.map((d) => {
  const statuses =
    ghJson<Array<{ state: string }>>(`repos/${repo}/deployments/${d.id}/statuses?per_page=5`) ?? [];
  return {
    id: d.id,
    sha: d.sha,
    environment: d.environment,
    latestStatus: statuses[0]?.state ?? null,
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
    workflowRunConclusion: process.env['WR_CONCLUSION'] || undefined,
    workflowRunEvent: process.env['WR_EVENT'] || undefined,
    workflowRunBranch: process.env['WR_BRANCH'] || undefined,
    workflowRunAttempt: Number(process.env['WR_ATTEMPT'] || '0') || undefined,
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
