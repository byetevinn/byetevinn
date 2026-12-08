import { execFileSync } from 'node:child_process';
import { evaluateMergeGuard } from '../lib/merge-guard.ts';

function ghJson<T>(args: string[]): T {
  const out = execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 });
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
  base: { ref: string; sha: string };
  head: { sha: string; repo?: { fork?: boolean } | null };
  user: { login: string };
}>(['api', `repos/${repo}/pulls/${pr}`]);

const mainBranch = ghJson<{ commit: { sha: string } }>(['api', `repos/${repo}/branches/main`]);

const protection = ghJson<{
  required_status_checks?: { strict?: boolean; contexts?: string[] };
  enforce_admins?: { enabled?: boolean };
  required_linear_history?: { enabled?: boolean };
}>(['api', `repos/${repo}/branches/main/protection`]);

const files = ghJson<Array<{ filename: string; previous_filename?: string }>>([
  'api',
  '--paginate',
  `repos/${repo}/pulls/${pr}/files?per_page=100`,
]);
const changedPaths: string[] = [];
for (const f of files) {
  if (f.previous_filename) changedPaths.push(f.previous_filename);
  if (f.filename) changedPaths.push(f.filename);
}

const runsResp = ghJson<{
  workflow_runs: Array<{
    id: number;
    path: string;
    head_sha: string;
    head_commit?: { tree_id?: string };
    status: string;
    conclusion: string | null;
    event: string;
  }>;
}>([
  'api',
  `repos/${repo}/actions/runs?head_sha=${prData.head.sha}&event=pull_request&per_page=20`,
]);

const ciRun = runsResp.workflow_runs.find((r) => r.path === '.github/workflows/ci.yml') ?? null;

let gateConclusion: string | null = null;
if (ciRun) {
  const jobsResp = ghJson<{
    jobs: Array<{ name: string; conclusion: string | null }>;
  }>(['api', `repos/${repo}/actions/runs/${ciRun.id}/jobs?per_page=50`]);
  gateConclusion = jobsResp.jobs.find((j) => j.name === 'gate')?.conclusion ?? null;
}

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
  authorLogin: prData.user.login,
  baseRef: prData.base.ref,
  baseSha: prData.base.sha,
  currentMainTipSha: mainBranch.commit.sha,
  headSha: prData.head.sha,
  expectedHeadSha: expectedHead,
  testedTreeSha: ciRun?.head_commit?.tree_id,
  expectedTreeSha: expectedTree,
  mergeable: mergeableState,
  changedPaths,
  branchProtection: {
    strict: Boolean(protection.required_status_checks?.strict),
    enforceAdmins: Boolean(protection.enforce_admins?.enabled),
    linear: Boolean(protection.required_linear_history?.enabled),
    requiredContexts: protection.required_status_checks?.contexts ?? [],
  },
  ciRun: {
    id: ciRun?.id ?? null,
    workflowPath: ciRun?.path ?? null,
    headSha: ciRun?.head_sha ?? null,
    status: ciRun?.status ?? null,
    conclusion: ciRun?.conclusion ?? null,
    gateConclusion,
  },
});

console.log(JSON.stringify(result, null, 2));
if (result.status === 'REVIEW_REQUIRED') process.exit(2);
if (result.status !== 'READY_TO_MERGE') process.exit(1);
