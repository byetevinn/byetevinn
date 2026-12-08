import {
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

export interface GateReuseEvidence {
  ok: boolean;
  prNumber: number | null;
  prRunId: number | null;
  prRunAttempt: number | null;
  reason: string;
}

export interface GateReceipt {
  schemaVersion: '1.0.0';
  runId: number | null;
  runAttempt: number | null;
  repository: string;
  eventName: string;
  baseSha: string;
  headSha: string;
  testedSha: string | null;
  testedTreeSha: string | null;
  policyDigest: string | null;
  profile: string;
  decision: 'PASS' | 'FAIL' | 'REUSED';
  checks: Array<{ name: string; conclusion: string; stepsCount: number }>;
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
  isExternalPr?: boolean;
  gitVerify?: GitVerifyResult | undefined;
  jobResults?: readonly JobExecutionEvidence[] | undefined;
  reuseEvidence?: GateReuseEvidence | undefined;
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

function getRequiredChecks(plan: AnyClassificationPlan | null): string[] {
  if (!plan) return ['check (node 22)', 'check (node 24)', 'e2e (dashboard smoke)'];
  if (plan.schemaVersion === '2.0.0') return [...plan.requiredChecks];
  const out = plan.nodeMatrix.map((n) => `check (node ${n})`);
  if (plan.runE2e || plan.profile === 'FULL') out.push('e2e (dashboard smoke)');
  return out.sort();
}

function validateJobEvidence(
  requiredChecks: readonly string[],
  jobResults: readonly JobExecutionEvidence[],
  reasons: string[],
): void {
  if (requiredChecks.length === 0) {
    reasons.push('empty requiredChecks matrix is not allowed');
    return;
  }
  const byName = new Map<string, JobExecutionEvidence[]>();
  for (const job of jobResults) {
    if (job.name === 'classify' || job.name === 'gate') continue;
    const list = byName.get(job.name) ?? [];
    list.push(job);
    byName.set(job.name, list);
  }
  for (const req of requiredChecks) {
    const matches = byName.get(req) ?? [];
    if (matches.length === 0) {
      reasons.push(`missing required job receipt: ${req}`);
      continue;
    }
    if (matches.length > 1) {
      reasons.push(`duplicate job receipt for: ${req}`);
      continue;
    }
    const job = matches[0]!;
    if (job.status !== 'completed' || job.conclusion !== 'success') {
      reasons.push(
        `required job "${req}" did not succeed (status=${job.status}, conclusion=${job.conclusion ?? 'none'})`,
      );
    }
    if (!job.stepsExecuted || job.stepsExecuted.length === 0) {
      reasons.push(`required job "${req}" has no executed steps recorded`);
    }
  }
  const reqSet = new Set(requiredChecks);
  for (const [name, list] of byName) {
    if (!reqSet.has(name)) {
      for (const job of list) {
        if (job.conclusion === 'failure' || job.conclusion === 'cancelled') {
          reasons.push(`non-required job "${name}" failed or was cancelled (${job.conclusion})`);
        } else if (job.conclusion === 'success') {
          reasons.push(`unexpected unscheduled job receipt: ${name}`);
        }
      }
    }
  }
}

/**
 * Fail-closed CI gate evaluator (DEV-05 / COR-01 / R02 / R04).
 * Validates plan v2 digest, tested tree/parents, individual jobs/steps, external PRs, and reuse receipts.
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
    if (input.profile && input.profile !== p.profile) {
      reasons.push(`profile mismatch (${input.profile} != ${p.profile})`);
    }
    if (p.trustSurfaceTouched && p.profile !== 'FULL') {
      reasons.push('trust-surface change cannot reduce profile below FULL');
    }
    if (isExternal && p.profile !== 'FULL') {
      reasons.push('external/fork PR must run FULL profile');
    }
    if (isInitialPush && p.profile !== 'FULL') {
      reasons.push('initial push without base commit must run FULL profile');
    }
    if (p.nodeMatrix.length === 0) {
      reasons.push('plan nodeMatrix cannot be empty');
    }
  }

  const isValidReuse =
    eventName === 'push' &&
    Boolean(input.reuseEvidence?.ok) &&
    plan !== null &&
    plan.profile !== 'FULL' &&
    !plan.trustSurfaceTouched;

  if (input.reuseEvidence && !input.reuseEvidence.ok && eventName === 'push') {
    if (input.checkResult === 'skipped') {
      reasons.push(`invalid PR->main reuse rejected: ${input.reuseEvidence.reason}`);
    }
  }

  const e2eRequired = plan ? plan.runE2e || plan.profile === 'FULL' : true;
  if (!isValidReuse) {
    if (input.checkResult !== 'success') {
      reasons.push(`check job did not succeed (${input.checkResult || 'missing'})`);
    }
    if (e2eRequired) {
      if (input.e2eResult !== 'success') {
        reasons.push(`required e2e job did not succeed (${input.e2eResult || 'missing'})`);
      }
    } else if (input.e2eResult === 'failure' || input.e2eResult === 'cancelled') {
      reasons.push(`e2e job failed or was cancelled (${input.e2eResult})`);
    }
    if (input.jobResults) {
      validateJobEvidence(getRequiredChecks(plan), input.jobResults, reasons);
    }
  }

  if (input.gitVerify && !isInitialPush) {
    if (!input.gitVerify.baseExists) reasons.push('baseSha commit object missing in repository');
    if (!input.gitVerify.headExists) reasons.push('headSha commit object missing in repository');
    if (!input.gitVerify.mergeBaseOk) {
      reasons.push('no valid merge-base between baseSha and headSha');
    }
    if (input.gitVerify.mergeParentsOk === false) {
      reasons.push('tested merge commit parents do not match baseSha and headSha');
    }
    if (input.gitVerify.testedTreeMatches === false) {
      reasons.push('checked-out git tree does not match plan testedTreeSha');
    }
  }

  const ok = reasons.length === 0;
  const decision: GateReceipt['decision'] = !ok ? 'FAIL' : isValidReuse ? 'REUSED' : 'PASS';
  const trustTouched = Boolean(plan?.trustSurfaceTouched);
  const autoMergeAllowed = ok && !isExternal && !trustTouched;
  const profileLabel = plan?.profile ?? input.profile ?? 'UNKNOWN';
  const planV2 = plan?.schemaVersion === '2.0.0' ? (plan as ClassificationPlan) : null;

  const receipt: GateReceipt = {
    schemaVersion: '1.0.0',
    runId: input.runId ?? null,
    runAttempt: input.runAttempt ?? null,
    repository,
    eventName,
    baseSha: input.baseSha,
    headSha: input.headSha,
    testedSha: input.testedSha ?? planV2?.testedSha ?? null,
    testedTreeSha: input.testedTreeSha ?? planV2?.testedTreeSha ?? null,
    policyDigest: plan?.planDigest ?? null,
    profile: profileLabel,
    decision,
    checks: (input.jobResults ?? []).map((j) => ({
      name: j.name,
      conclusion: j.conclusion ?? j.status,
      stepsCount: j.stepsExecuted?.length ?? 0,
    })),
    reasons,
  };

  const summaryMarkdown = [
    `### CI Gate (${decision})`,
    `- **Repository / Event**: \`${repository}\` (\`${eventName}\`)`,
    `- **Profile**: \`${profileLabel}\` (draft: \`${String(input.isDraft)}\`, external: \`${String(isExternal)}\`, autoMerge: \`${String(autoMergeAllowed)}\`)`,
    `- **HEAD / BASE**: \`${input.headSha || 'none'}\` / \`${input.baseSha || 'none'}\``,
    `- **Tested SHA / Tree**: \`${receipt.testedSha ?? 'none'}\` / \`${receipt.testedTreeSha ?? 'none'}\``,
    `- **Plan Digest**: \`${plan?.planDigest ?? 'none'}\``,
    ...(isValidReuse
      ? [
          `- **Reuse**: PR #${String(input.reuseEvidence?.prNumber ?? '?')} run ${String(input.reuseEvidence?.prRunId ?? '?')} (${input.reuseEvidence?.reason ?? 'verified'})`,
        ]
      : []),
    `- **Jobs**: classify=\`${input.classifyResult}\`, check=\`${input.checkResult}\`, e2e=\`${input.e2eResult}\` (required=\`${String(e2eRequired)}\`)`,
    ...(reasons.length > 0 ? [`- **Blocking reasons**: ${reasons.join('; ')}`] : []),
    '',
    '<!-- byetevinn-gate-receipt:' + JSON.stringify(receipt) + ' -->',
  ].join('\n');

  return { ok, autoMergeAllowed, reasons, plan, receipt, summaryMarkdown };
}
