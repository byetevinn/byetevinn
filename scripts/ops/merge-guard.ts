import { execFileSync } from 'node:child_process';
import { evaluateMergeGuard } from '../lib/merge-guard.ts';

function ghJson<T>(args: string[]): T {
  const out = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(out) as T;
}

function parseCliArgs(argv: readonly string[]): {
  pr: number;
  expectedHead?: string | undefined;
  expectedTree?: string | undefined;
  repo: string;
} {
  let pr = 0;
  let expectedHead: string | undefined;
  let expectedTree: string | undefined;
  let repo = process.env['GITHUB_REPOSITORY'] ?? 'byetevinn/byetevinn';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--pr' && argv[i + 1]) pr = Number(argv[++i]);
    else if (a.startsWith('--pr=')) pr = Number(a.slice('--pr='.length));
    else if (a === '--head' && argv[i + 1]) expectedHead = argv[++i];
    else if (a.startsWith('--head=')) expectedHead = a.slice('--head='.length);
    else if (a === '--tree' && argv[i + 1]) expectedTree = argv[++i];
    else if (a.startsWith('--tree=')) expectedTree = a.slice('--tree='.length);
    else if (a === '--repo' && argv[i + 1]) repo = argv[++i]!;
  }
  if (!Number.isInteger(pr) || pr <= 0) {
    console.error('Uso: pnpm ops:merge-guard --pr <numero> [--head <sha>] [--tree <sha>]');
    process.exit(1);
  }
  return { pr, expectedHead, expectedTree, repo };
}

const { pr, expectedHead, expectedTree, repo } = parseCliArgs(process.argv.slice(2));

const prData = ghJson<{
  number: number;
  state: string;
  draft: boolean;
  mergeable: boolean | null;
  mergeable_state: string;
  merge_commit_sha: string | null;
  base: { ref: string; sha: string };
  head: { sha: string; repo?: { full_name?: string; fork?: boolean } | null };
  user: { login: string };
}>(['api', `repos/${repo}/pulls/${pr}`]);

const mainBranch = ghJson<{ commit: { sha: string } }>(['api', `repos/${repo}/branches/main`]);

const protection = ghJson<{
  required_status_checks?: {
    strict?: boolean;
    contexts?: string[];
    checks?: Array<{ context: string; app_id: number | null }>;
  };
  enforce_admins?: { enabled?: boolean };
  required_linear_history?: { enabled?: boolean };
}>(['api', `repos/${repo}/branches/main/protection`]);

const changedPaths: string[] = [];
for (let page = 1; page <= 30; page++) {
  const files = ghJson<Array<{ filename: string; previous_filename?: string }>>([
    'api',
    `repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`,
  ]);
  for (const f of files) {
    if (f.previous_filename) changedPaths.push(f.previous_filename);
    if (f.filename) changedPaths.push(f.filename);
  }
  if (files.length < 100) break;
}

let testedTreeSha: string | null = null;
let mergeParentsVerified = false;
if (prData.merge_commit_sha) {
  try {
    const mergeCommit = ghJson<{
      tree: { sha: string };
      parents: Array<{ sha: string }>;
    }>(['api', `repos/${repo}/git/commits/${prData.merge_commit_sha}`]);
    testedTreeSha = mergeCommit.tree.sha;
    const parentShas = new Set(mergeCommit.parents.map((p) => p.sha));
    mergeParentsVerified = parentShas.has(prData.base.sha) && parentShas.has(prData.head.sha);
  } catch {
    testedTreeSha = null;
    mergeParentsVerified = false;
  }
}

const runsResp = ghJson<{
  workflow_runs: Array<{
    id: number;
    run_attempt: number;
    path: string;
    head_sha: string;
    status: string;
    conclusion: string | null;
  }>;
}>([
  'api',
  `repos/${repo}/actions/runs?head_sha=${prData.head.sha}&event=pull_request&per_page=20`,
]);

const ciRun = runsResp.workflow_runs.find((r) => r.path === '.github/workflows/ci.yml') ?? null;

let gateConclusion: string | null = null;
let requiredJobsAndStepsOk = false;
if (ciRun) {
  const attempt = ciRun.run_attempt || 1;
  const jobsResp = ghJson<{
    jobs: Array<{
      name: string;
      status: string;
      conclusion: string | null;
      steps?: Array<{ name: string; conclusion: string | null }>;
    }>;
  }>(['api', `repos/${repo}/actions/runs/${ciRun.id}/attempts/${attempt}/jobs?per_page=50`]);

  const byName = new Map(jobsResp.jobs.map((j) => [j.name, j]));
  const gateJob = byName.get('gate');
  gateConclusion = gateJob?.conclusion ?? null;

  const hasStep = (job: typeof gateJob, exact: string): boolean =>
    Boolean(
      job?.status === 'completed' &&
      job.conclusion === 'success' &&
      job.steps?.some((s) => s.name === exact && s.conclusion === 'success'),
    );

  const clsOk = hasStep(byName.get('classify'), 'Classify repository changes');
  const n24 = byName.get('check (node 24)');
  const n22 = byName.get('check (node 22)');
  const e2e = byName.get('e2e (dashboard smoke)');
  const gateOk = hasStep(gateJob, 'Evaluate fail-closed gate');
  const n24Tree = hasStep(n24, 'Checkout tested SHA and verify tree');

  if (clsOk && gateOk && n24Tree) {
    if (hasStep(n24, 'Run pnpm check:changed')) {
      requiredJobsAndStepsOk = true;
    } else if (hasStep(n24, 'Run pnpm check:full')) {
      requiredJobsAndStepsOk =
        hasStep(n22, 'Checkout tested SHA and verify tree') &&
        hasStep(n22, 'Run pnpm check:full') &&
        hasStep(e2e, 'Checkout tested SHA and verify tree') &&
        hasStep(e2e, 'Run pnpm build (fixture)') &&
        hasStep(e2e, 'Run pnpm test:e2e');
    } else if (hasStep(n24, 'Run pnpm check:affected')) {
      const n22Ok =
        hasStep(n22, 'Checkout tested SHA and verify tree') &&
        hasStep(n22, 'Run pnpm test:affected');
      const e2eOk =
        Boolean(e2e) &&
        hasStep(e2e, 'Checkout tested SHA and verify tree') &&
        hasStep(e2e, 'Run pnpm build (fixture)') &&
        (hasStep(e2e, 'Run pnpm test:e2e:affected') || hasStep(e2e, 'Run pnpm test:e2e'));
      // Without reading classify's plan output, only mark proven when E2E also ran and succeeded.
      requiredJobsAndStepsOk = n22Ok && e2eOk;
    }
  }
}

const gateCheck = protection.required_status_checks?.checks?.find((c) => c.context === 'gate');
const mergeableState =
  prData.mergeable === true
    ? 'MERGEABLE'
    : prData.mergeable === false
      ? 'CONFLICTING'
      : prData.mergeable_state.toUpperCase();

const result = evaluateMergeGuard({
  repository: repo,
  prNumber: prData.number,
  prState: prData.state.toUpperCase(),
  isDraft: prData.draft,
  isExternalPr: Boolean(prData.head.repo?.fork),
  headRepoFullName: prData.head.repo?.full_name ?? null,
  authorLogin: prData.user.login,
  baseRef: prData.base.ref,
  baseSha: prData.base.sha,
  currentMainTipSha: mainBranch.commit.sha,
  headSha: prData.head.sha,
  expectedHeadSha: expectedHead,
  testedTreeSha,
  expectedTreeSha: expectedTree,
  mergeParentsVerified,
  mergeable: mergeableState,
  changedPaths,
  branchProtection: {
    strict: Boolean(protection.required_status_checks?.strict),
    enforceAdmins: Boolean(protection.enforce_admins?.enabled),
    linear: Boolean(protection.required_linear_history?.enabled),
    requiredContexts: protection.required_status_checks?.contexts ?? [],
    gateAppId: gateCheck?.app_id ?? null,
  },
  ciRun: {
    id: ciRun?.id ?? null,
    attempt: ciRun?.run_attempt ?? null,
    workflowPath: ciRun?.path ?? null,
    headSha: ciRun?.head_sha ?? null,
    status: ciRun?.status ?? null,
    conclusion: ciRun?.conclusion ?? null,
    gateConclusion,
    requiredJobsAndStepsOk,
    // GitHub pulls/{pr}.merge_commit_sha is not cryptographically bound to ciRun without a run receipt.
    testedTreeBoundToRun: false,
  },
});

console.log(JSON.stringify(result, null, 2));
if (result.status === 'REVIEW_REQUIRED') process.exit(2);
if (result.status !== 'READY_TO_MERGE') process.exit(1);
