import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import {
  evaluateGate,
  type GateReuseEvidence,
  type GitVerifyResult,
  type JobExecutionEvidence,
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

function gitOk(args: string[]): boolean {
  return gitOut(args) !== null;
}

function verifyGitAncestry(
  baseSha: string,
  headSha: string,
  testedSha: string,
  expectedTreeSha: string,
  eventName: string,
): GitVerifyResult | undefined {
  if (!baseSha || !headSha || /^0{40}$/.test(baseSha)) return undefined;
  const baseExists = gitOk(['cat-file', '-e', `${baseSha}^{commit}`]);
  const headExists = gitOk(['cat-file', '-e', `${headSha}^{commit}`]);
  const mergeBaseOk = baseExists && headExists && gitOk(['merge-base', baseSha, headSha]);

  let mergeParentsOk: boolean | undefined;
  if (eventName === 'pull_request' && testedSha && testedSha !== headSha) {
    const parentsRaw = gitOut(['rev-list', '--parents', '-n', '1', testedSha]);
    const parents = parentsRaw ? parentsRaw.split(/\s+/).slice(1) : [];
    mergeParentsOk = parents.includes(baseSha) && parents.includes(headSha);
  }

  let testedTreeMatches: boolean | undefined;
  if (testedSha && expectedTreeSha) {
    const actualTree = gitOut(['rev-parse', `${testedSha}^{tree}`]);
    testedTreeMatches = actualTree === expectedTreeSha;
  }

  return { baseExists, headExists, mergeBaseOk, mergeParentsOk, testedTreeMatches };
}

function fetchJobEvidence(
  repository: string,
  runId: number | null,
  runAttempt: number | null,
): JobExecutionEvidence[] | undefined {
  if (!process.env['GH_TOKEN'] || !runId) return undefined;
  try {
    const attempt = runAttempt && runAttempt > 0 ? runAttempt : 1;
    const out = execFileSync(
      'gh',
      ['api', `repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=50`],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const parsed = JSON.parse(out) as {
      jobs: Array<{
        name: string;
        status: string;
        conclusion: string | null;
        steps?: Array<{ name: string; conclusion: string | null }>;
      }>;
    };
    return parsed.jobs.map((j) => ({
      name: j.name,
      status: j.status,
      conclusion: j.conclusion,
      stepsExecuted: (j.steps ?? []).filter((s) => s.conclusion === 'success').map((s) => s.name),
    }));
  } catch {
    return undefined;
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
const jobResults = fetchJobEvidence(repository, runId, runAttempt);

let reuseEvidence: GateReuseEvidence | undefined;
if (process.env['REUSE_JSON']) {
  try {
    reuseEvidence = JSON.parse(process.env['REUSE_JSON']) as GateReuseEvidence;
  } catch {
    reuseEvidence = {
      ok: false,
      prNumber: null,
      prRunId: null,
      prRunAttempt: null,
      reason: 'malformed REUSE_JSON',
    };
  }
}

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
  isExternalPr: process.env['IS_EXTERNAL_PR'] === 'true',
  ...(gitVerify ? { gitVerify } : {}),
  ...(jobResults ? { jobResults } : {}),
  ...(reuseEvidence ? { reuseEvidence } : {}),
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
