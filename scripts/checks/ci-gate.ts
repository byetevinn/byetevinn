import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { evaluateGate, type GitVerifyResult } from '../lib/ci-gate.ts';

function gitOk(args: string[]): boolean {
  try {
    execFileSync('git', args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function verifyGitAncestry(baseSha: string, headSha: string): GitVerifyResult | undefined {
  if (!baseSha || !headSha || /^0{40}$/.test(baseSha)) return undefined;
  const baseExists = gitOk(['cat-file', '-e', `${baseSha}^{commit}`]);
  const headExists = gitOk(['cat-file', '-e', `${headSha}^{commit}`]);
  const mergeBaseOk = baseExists && headExists && gitOk(['merge-base', baseSha, headSha]);
  return { baseExists, headExists, mergeBaseOk };
}

const headSha = process.env['HEAD_SHA'] ?? '';
const baseSha = process.env['BASE_SHA'] ?? '';
const gitVerify =
  process.env['VERIFY_GIT_ANCESTRY'] === 'false' ? undefined : verifyGitAncestry(baseSha, headSha);

const outcome = evaluateGate({
  isDraft: process.env['IS_DRAFT'] === 'true',
  repository: process.env['REPOSITORY'] ?? '',
  eventName: process.env['EVENT_NAME'] ?? '',
  classifyResult: process.env['CLS_RESULT'] ?? '',
  profile: process.env['CLS_PROFILE'] ?? '',
  planJson: process.env['PLAN_JSON'] ?? null,
  checkResult: process.env['CHECK_RESULT'] ?? '',
  e2eResult: process.env['E2E_RESULT'] ?? '',
  runE2e: process.env['RUN_E2E'] === 'true',
  headSha,
  baseSha,
  isExternalPr: process.env['IS_EXTERNAL_PR'] === 'true',
  ...(gitVerify ? { gitVerify } : {}),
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
  }),
);
if (!outcome.ok) {
  process.exit(1);
}
