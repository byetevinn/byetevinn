import { parseAndVerifyPlan, type ClassificationPlan } from './ci-plan.ts';

export interface GitVerifyResult {
  baseExists: boolean;
  headExists: boolean;
  mergeBaseOk: boolean;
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
  isExternalPr?: boolean;
  gitVerify?: GitVerifyResult | undefined;
}

export interface GateOutcome {
  ok: boolean;
  autoMergeAllowed: boolean;
  reasons: string[];
  plan: ClassificationPlan | null;
  summaryMarkdown: string;
}

const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_EVENTS = new Set(['pull_request', 'push', 'workflow_dispatch']);

/**
 * Fail-closed CI gate evaluator (DEV-05 / DEV-15 / COR-01).
 * Rejects drafts, missing/invalid/zero baseSha on PRs, tampered/missing plan digests,
 * external PRs without FULL, trust-surface reductions, skipped/cancelled/failed jobs, and invalid git ancestry.
 */
export function evaluateGate(input: GateInput): GateOutcome {
  const reasons: string[] = [];
  const repository = input.repository ?? 'byetevinn/byetevinn';
  const eventName = input.eventName ?? 'pull_request';
  const isExternal = Boolean(input.isExternalPr);

  if (input.isDraft) {
    reasons.push('draft PR cannot pass merge gate');
  }
  if (!REPO_RE.test(repository)) {
    reasons.push(`invalid repository identifier: "${repository}"`);
  }
  if (!ALLOWED_EVENTS.has(eventName)) {
    reasons.push(`unsupported CI event: "${eventName}"`);
  }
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
    headSha: input.headSha,
    baseSha: input.baseSha,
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
  }

  if (input.checkResult !== 'success') {
    reasons.push(`check job did not succeed (${input.checkResult || 'missing'})`);
  }

  const e2eRequired = plan ? plan.runE2e || plan.profile === 'FULL' : true;
  if (e2eRequired) {
    if (input.e2eResult !== 'success') {
      reasons.push(`required e2e job did not succeed (${input.e2eResult || 'missing'})`);
    }
  } else if (input.e2eResult === 'failure' || input.e2eResult === 'cancelled') {
    reasons.push(`e2e job failed or was cancelled (${input.e2eResult})`);
  }

  if (input.gitVerify && !isInitialPush) {
    if (!input.gitVerify.baseExists) reasons.push('baseSha commit object missing in repository');
    if (!input.gitVerify.headExists) reasons.push('headSha commit object missing in repository');
    if (!input.gitVerify.mergeBaseOk)
      reasons.push('no valid merge-base between baseSha and headSha');
  }

  const ok = reasons.length === 0;
  const autoMergeAllowed = ok && !isExternal;
  const profileLabel = plan?.profile ?? input.profile ?? 'UNKNOWN';
  const summaryMarkdown = [
    `### CI Gate (${ok ? 'PASS' : 'FAIL'})`,
    `- **Repository / Event**: \`${repository}\` (\`${eventName}\`)`,
    `- **Profile**: \`${profileLabel}\` (draft: \`${String(input.isDraft)}\`, external: \`${String(isExternal)}\`, autoMerge: \`${String(autoMergeAllowed)}\`)`,
    `- **HEAD**: \`${input.headSha || 'none'}\``,
    `- **BASE**: \`${input.baseSha || 'none'}\``,
    `- **Plan Digest**: \`${plan?.planDigest ?? 'none'}\``,
    `- **Jobs**: classify=\`${input.classifyResult}\`, check=\`${input.checkResult}\`, e2e=\`${input.e2eResult}\` (required=\`${String(e2eRequired)}\`)`,
    ...(reasons.length > 0 ? [`- **Blocking reasons**: ${reasons.join('; ')}`] : []),
  ].join('\n');

  return { ok, autoMergeAllowed, reasons, plan, summaryMarkdown };
}
