import {
  expectedRequiredChecks,
  parseAndVerifyPlan,
  type AnyClassificationPlan,
  type ClassificationPlan,
} from './ci-plan.ts';

export interface GitVerifyResult {
  baseExists: boolean;
  headExists: boolean;
  mergeBaseOk: boolean;
  mergeParentsOk?: boolean | undefined;
  testedTreeMatches?: boolean | undefined;
}

export interface JobExecutionEvidence {
  name: string;
  status: string;
  conclusion: string | null;
  stepsExecuted?: readonly string[] | undefined;
}

export interface WorkflowRunMeta {
  path: string;
  repository: string;
  event: string;
  headSha: string;
  runId: number;
  runAttempt: number;
}

export interface GateReceipt {
  schemaVersion: '2.0.0';
  runId: number | null;
  runAttempt: number | null;
  workflowPath: string | null;
  repository: string;
  eventName: string;
  baseSha: string;
  headSha: string;
  testedSha: string | null;
  testedTreeSha: string | null;
  policyDigest: string | null;
  policyRevision: string | null;
  profile: string;
  decision: 'PASS' | 'FAIL';
  checks: Array<{ name: string; conclusion: string; stepsExecuted: string[] }>;
  reasons: string[];
}

export interface GateInput {
  isDraft: boolean;
  repository?: string;
  eventName?: string;
  classifyResult: string;
  profile?: string;
  planJson?: string | null;
  checkResult: string;
  e2eResult: string;
  runE2e?: boolean;
  headSha: string;
  baseSha: string;
  testedSha?: string | undefined;
  testedTreeSha?: string | undefined;
  policyRevision?: string | undefined;
  runId?: number | null | undefined;
  runAttempt?: number | null | undefined;
  workflowRunMeta?: WorkflowRunMeta | undefined;
  isExternalPr?: boolean;
  gitVerify?: GitVerifyResult | undefined;
  jobResults?: readonly JobExecutionEvidence[] | undefined;
}

export interface GateOutcome {
  ok: boolean;
  autoMergeAllowed: boolean;
  reasons: string[];
  plan: AnyClassificationPlan | null;
  receipt: GateReceipt;
  summaryMarkdown: string;
}

const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_EVENTS = new Set(['pull_request', 'push', 'workflow_dispatch', 'schedule']);

export function requiredStepsForJob(jobName: string, plan: AnyClassificationPlan): string[] {
  const checkout = 'Checkout tested SHA and verify tree';
  if (jobName === 'classify') return ['Classify repository changes'];
  if (jobName === 'check (node 24)') {
    if (plan.profile === 'FAST') return [checkout, 'Run pnpm check:changed'];
    if (plan.profile === 'STANDARD') return [checkout, 'Run pnpm check:affected'];
    return [checkout, 'Run pnpm check:full'];
  }
  if (jobName === 'check (node 22)') {
    if (plan.profile === 'STANDARD') return [checkout, 'Run pnpm test:affected'];
    return [checkout, 'Run pnpm check:full'];
  }
  if (jobName === 'e2e (dashboard smoke)') {
    const e2eStep = plan.e2eSuite === 'smoke' ? 'Run pnpm test:e2e:affected' : 'Run pnpm test:e2e';
    return [checkout, 'Run pnpm build (fixture)', e2eStep];
  }
  return [];
}

function validateJobEvidence(
  plan: AnyClassificationPlan,
  jobResults: readonly JobExecutionEvidence[] | undefined,
  reasons: string[],
): void {
  if (!jobResults || jobResults.length === 0) {
    reasons.push('missing GitHub API job/step receipts');
    return;
  }
  const requiredChecks = expectedRequiredChecks(plan.profile, plan.runE2e);
  const byName = new Map<string, JobExecutionEvidence[]>();
  for (const job of jobResults) {
    if (job.name === 'gate') continue;
    const list = byName.get(job.name) ?? [];
    list.push(job);
    byName.set(job.name, list);
  }

  for (const req of ['classify', ...requiredChecks]) {
    const matches = byName.get(req) ?? [];
    if (matches.length !== 1) {
      reasons.push(
        matches.length === 0
          ? `missing required job receipt: ${req}`
          : `duplicate job receipt for: ${req}`,
      );
      continue;
    }
    const job = matches[0]!;
    if (job.status !== 'completed' || job.conclusion !== 'success') {
      reasons.push(
        `required job "${req}" did not succeed (status=${job.status}, conclusion=${job.conclusion ?? 'none'})`,
      );
      continue;
    }
    const executed = new Set(job.stepsExecuted ?? []);
    for (const step of requiredStepsForJob(req, plan)) {
      if (!executed.has(step)) {
        reasons.push(`required job "${req}" missing required step: ${step}`);
      }
    }
  }

  const allowedSet = new Set(['classify', ...requiredChecks]);
  for (const [name, list] of byName) {
    if (allowedSet.has(name)) continue;
    for (const job of list) {
      if (job.conclusion === 'failure' || job.conclusion === 'cancelled') {
        reasons.push(`non-required job "${name}" failed or was cancelled (${job.conclusion})`);
      } else if (job.conclusion === 'success') {
        reasons.push(`unexpected unscheduled job receipt: ${name}`);
      }
    }
  }
}

/**
 * Fail-closed CI gate evaluator (DEV-05 / COR-01 / R02 / A02).
 * Requires valid plan v2, non-zero SHAs, git ancestry + merge parents + tree match,
 * and GitHub API receipts verifying exact required jobs and steps per profile.
 */
export function evaluateGate(input: GateInput): GateOutcome {
  const reasons: string[] = [];
  const repository = input.repository ?? 'byetevinn/byetevinn';
  const eventName = input.eventName ?? 'pull_request';
  const isExternal = Boolean(input.isExternalPr);

  if (input.isDraft) reasons.push('draft PR cannot pass merge gate');
  if (!REPO_RE.test(repository)) reasons.push(`invalid repository identifier: "${repository}"`);
  if (!ALLOWED_EVENTS.has(eventName)) reasons.push(`unsupported CI event: "${eventName}"`);
  if (!SHA_RE.test(input.headSha) || ZERO_SHA.test(input.headSha)) {
    reasons.push(`invalid or missing HEAD SHA: "${input.headSha}"`);
  }

  const isInitialPush = eventName === 'push' && ZERO_SHA.test(input.baseSha);
  if (!SHA_RE.test(input.baseSha) || (ZERO_SHA.test(input.baseSha) && !isInitialPush)) {
    reasons.push(`invalid or missing BASE SHA: "${input.baseSha}"`);
  } else if (eventName === 'pull_request' && input.baseSha === input.headSha) {
    reasons.push('pull_request baseSha and headSha must differ');
  }

  if (input.classifyResult !== 'success') {
    reasons.push(`classify job did not succeed (${input.classifyResult || 'missing'})`);
  }

  if (input.workflowRunMeta) {
    const m = input.workflowRunMeta;
    if (m.path !== '.github/workflows/ci.yml') reasons.push(`unexpected workflow path: ${m.path}`);
    if (m.repository !== repository) reasons.push(`workflow repository mismatch: ${m.repository}`);
    if (m.event !== eventName) reasons.push(`workflow event mismatch: ${m.event}`);
    if (input.runId && m.runId !== input.runId) reasons.push('workflow runId mismatch');
    if (input.runAttempt && m.runAttempt !== input.runAttempt)
      reasons.push('workflow runAttempt mismatch');
  }

  const planCheck = parseAndVerifyPlan(input.planJson, {
    repository,
    eventName,
    headSha: input.headSha,
    baseSha: input.baseSha,
    testedSha: input.testedSha,
    testedTreeSha: input.testedTreeSha,
    policyRevision: input.policyRevision,
  });
  const plan = planCheck.ok ? planCheck.plan : null;
  if (!planCheck.ok) {
    reasons.push(planCheck.reason);
  } else {
    const p = planCheck.plan;
    if (input.profile && input.profile !== p.profile)
      reasons.push(`profile mismatch (${input.profile} != ${p.profile})`);
    if (p.trustSurfaceTouched && p.profile !== 'FULL')
      reasons.push('trust-surface change cannot reduce profile below FULL');
    if (isExternal && p.profile !== 'FULL') reasons.push('external/fork PR must run FULL profile');
    if (isInitialPush && p.profile !== 'FULL')
      reasons.push('initial push without base commit must run FULL profile');
  }

  if (input.checkResult !== 'success')
    reasons.push(`check job did not succeed (${input.checkResult || 'missing'})`);
  const e2eRequired = plan ? plan.runE2e || plan.profile === 'FULL' : true;
  if (e2eRequired && input.e2eResult !== 'success') {
    reasons.push(`required e2e job did not succeed (${input.e2eResult || 'missing'})`);
  } else if (!e2eRequired && (input.e2eResult === 'failure' || input.e2eResult === 'cancelled')) {
    reasons.push(`e2e job failed or was cancelled (${input.e2eResult})`);
  }

  if (plan) validateJobEvidence(plan, input.jobResults, reasons);

  if (!isInitialPush) {
    if (!input.gitVerify) {
      reasons.push('missing git ancestry and tree verification');
    } else {
      if (!input.gitVerify.baseExists) reasons.push('baseSha commit object missing in repository');
      if (!input.gitVerify.headExists) reasons.push('headSha commit object missing in repository');
      if (!input.gitVerify.mergeBaseOk)
        reasons.push('no valid merge-base between baseSha and headSha');
      if (eventName === 'pull_request' && input.gitVerify.mergeParentsOk !== true) {
        reasons.push('tested merge commit parents do not match baseSha and headSha');
      }
      if (input.gitVerify.testedTreeMatches !== true) {
        reasons.push('checked-out git tree does not match plan testedTreeSha');
      }
    }
  }

  const ok = reasons.length === 0;
  const decision: GateReceipt['decision'] = ok ? 'PASS' : 'FAIL';
  const autoMergeAllowed = ok && !isExternal && !Boolean(plan?.trustSurfaceTouched);
  const planV2 = plan?.schemaVersion === '2.0.0' ? (plan as ClassificationPlan) : null;

  const receipt: GateReceipt = {
    schemaVersion: '2.0.0',
    runId: input.runId ?? null,
    runAttempt: input.runAttempt ?? null,
    workflowPath: input.workflowRunMeta?.path ?? null,
    repository,
    eventName,
    baseSha: input.baseSha,
    headSha: input.headSha,
    testedSha: input.testedSha ?? planV2?.testedSha ?? null,
    testedTreeSha: input.testedTreeSha ?? planV2?.testedTreeSha ?? null,
    policyDigest: plan?.planDigest ?? null,
    policyRevision: input.policyRevision ?? planV2?.policyRevision ?? null,
    profile: plan?.profile ?? input.profile ?? 'UNKNOWN',
    decision,
    checks: (input.jobResults ?? []).map((j) => ({
      name: j.name,
      conclusion: j.conclusion ?? j.status,
      stepsExecuted: [...(j.stepsExecuted ?? [])],
    })),
    reasons,
  };

  const summaryMarkdown = [
    `### CI Gate (${decision})`,
    `- **Repository / Event**: \`${repository}\` (\`${eventName}\`)`,
    `- **Profile**: \`${receipt.profile}\` (draft: \`${String(input.isDraft)}\`, external: \`${String(isExternal)}\`, autoMerge: \`${String(autoMergeAllowed)}\`)`,
    `- **HEAD / BASE**: \`${input.headSha || 'none'}\` / \`${input.baseSha || 'none'}\``,
    `- **Tested SHA / Tree**: \`${receipt.testedSha ?? 'none'}\` / \`${receipt.testedTreeSha ?? 'none'}\``,
    `- **Plan Digest**: \`${plan?.planDigest ?? 'none'}\``,
    `- **Jobs**: classify=\`${input.classifyResult}\`, check=\`${input.checkResult}\`, e2e=\`${input.e2eResult}\` (required=\`${String(e2eRequired)}\`)`,
    ...(reasons.length > 0 ? [`- **Blocking reasons**: ${reasons.join('; ')}`] : []),
    '',
    '<!-- byetevinn-gate-receipt:' + JSON.stringify(receipt) + ' -->',
  ].join('\n');

  return { ok, autoMergeAllowed, reasons, plan, receipt, summaryMarkdown };
}
