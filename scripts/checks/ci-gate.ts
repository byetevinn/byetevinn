import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import {
  evaluateGate,
  type GitVerifyResult,
  type JobExecutionEvidence,
  type WorkflowRunMeta,
} from '../lib/ci-gate.ts';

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

function verifyGitAncestry(
  baseSha: string,
  headSha: string,
  testedSha: string,
  expectedTreeSha: string,
  eventName: string,
): GitVerifyResult | undefined {
  if (!baseSha || !headSha || /^0{40}$/.test(baseSha)) return undefined;
  const baseExists = gitOut(['cat-file', '-e', `${baseSha}^{commit}`]) !== null;
  const headExists = gitOut(['cat-file', '-e', `${headSha}^{commit}`]) !== null;
  const mergeBaseOk = baseExists && headExists && gitOut(['merge-base', baseSha, headSha]) !== null;

  let mergeParentsOk: boolean | undefined;
  if (eventName === 'pull_request' && testedSha) {
    const parentsRaw = gitOut(['rev-list', '--parents', '-n', '1', testedSha]);
    const parents = parentsRaw ? parentsRaw.split(/\s+/).slice(1) : [];
    mergeParentsOk = parents.includes(baseSha) && parents.includes(headSha);
  }

  let testedTreeMatches: boolean | undefined = false;
  if (testedSha && expectedTreeSha) {
    const actualTree = gitOut(['rev-parse', `${testedSha}^{tree}`]);
    testedTreeMatches = actualTree === expectedTreeSha;
  }

  return { baseExists, headExists, mergeBaseOk, mergeParentsOk, testedTreeMatches };
}

function fetchRunAndJobEvidence(
  repository: string,
  runId: number | null,
  runAttempt: number | null,
): { jobResults?: JobExecutionEvidence[]; workflowRunMeta?: WorkflowRunMeta } {
  if (!process.env['GH_TOKEN'] || !runId) return {};
  try {
    const attempt = runAttempt && runAttempt > 0 ? runAttempt : 1;
    const runOut = execFileSync('gh', ['api', `repos/${repository}/actions/runs/${runId}`], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const runObj = JSON.parse(runOut) as {
      id: number;
      path: string;
      event: string;
      head_sha: string;
      repository?: { full_name?: string };
    };
    const jobsOut = execFileSync(
      'gh',
      ['api', `repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=50`],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const jobsObj = JSON.parse(jobsOut) as {
      jobs: Array<{
        name: string;
        status: string;
        conclusion: string | null;
        steps?: Array<{ name: string; conclusion: string | null }>;
      }>;
    };
    return {
      workflowRunMeta: {
        path: runObj.path,
        repository: runObj.repository?.full_name ?? repository,
        event: runObj.event,
        headSha: runObj.head_sha,
        runId: runObj.id,
        runAttempt: attempt,
      },
      jobResults: jobsObj.jobs.map((j) => ({
        name: j.name,
        status: j.status,
        conclusion: j.conclusion,
        stepsExecuted: (j.steps ?? []).filter((s) => s.conclusion === 'success').map((s) => s.name),
      })),
    };
  } catch {
    return {};
  }
}

const repository = process.env['REPOSITORY'] ?? '';
const eventName = process.env['EVENT_NAME'] ?? '';
const headSha = process.env['HEAD_SHA'] ?? '';
const baseSha = process.env['BASE_SHA'] ?? '';
const testedSha = process.env['TESTED_SHA'] ?? '';
const testedTreeSha = process.env['TESTED_TREE_SHA'] ?? '';
const policyRevision = process.env['POLICY_REVISION'] ?? '';
const runIdNum = Number(process.env['GITHUB_RUN_ID'] ?? '');
const runAttemptNum = Number(process.env['GITHUB_RUN_ATTEMPT'] ?? '');
const runId = Number.isInteger(runIdNum) && runIdNum > 0 ? runIdNum : null;
const runAttempt = Number.isInteger(runAttemptNum) && runAttemptNum > 0 ? runAttemptNum : null;

const gitVerify = verifyGitAncestry(baseSha, headSha, testedSha, testedTreeSha, eventName);
const { jobResults, workflowRunMeta } = fetchRunAndJobEvidence(repository, runId, runAttempt);

const outcome = evaluateGate({
  isDraft: process.env['IS_DRAFT'] === 'true',
  repository,
  eventName,
  classifyResult: process.env['CLS_RESULT'] ?? '',
  profile: process.env['CLS_PROFILE'] ?? '',
  planJson: process.env['PLAN_JSON'] ?? null,
  checkResult: process.env['CHECK_RESULT'] ?? '',
  e2eResult: process.env['E2E_RESULT'] ?? '',
  runE2e: process.env['RUN_E2E'] === 'true',
  headSha,
  baseSha,
  testedSha: testedSha || undefined,
  testedTreeSha: testedTreeSha || undefined,
  policyRevision: policyRevision || undefined,
  runId,
  runAttempt,
  workflowRunMeta,
  isExternalPr: process.env['IS_EXTERNAL_PR'] === 'true',
  gitVerify,
  jobResults,
});

const summaryPath = process.env['GITHUB_STEP_SUMMARY'];
if (summaryPath) {
  appendFileSync(summaryPath, `${outcome.summaryMarkdown}\n`, 'utf8');
}

console.log(
  JSON.stringify({
    ok: outcome.ok,
    autoMergeAllowed: outcome.autoMergeAllowed,
    reasons: outcome.reasons,
    receipt: outcome.receipt,
  }),
);
if (!outcome.ok) {
  process.exit(1);
}
