const SHA_RE = /^[0-9a-f]{40}$/i;

const PROD_ROOT_FILES = new Set([
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'package.json',
  'tsconfig.base.json',
  '.github/workflows/deploy-pages.yml',
  'scripts/lib/cd-eligibility.ts',
  'scripts/checks/check-cd.ts',
  'scripts/checks/verify-build.ts',
]);
const PROD_WORKSPACE_PREFIXES = [
  'apps/dashboard/',
  'packages/contracts/',
  'packages/i18n/',
  'packages/design/',
];
const NON_PROD_PATTERNS = [/\/tests\//, /\.test\.tsx?$/, /\.spec\.tsx?$/, /\.md$/];

/**
 * Determines whether a set of changed paths requires a static dashboard Pages deploy.
 * Fail-safe: `null` (unavailable diff) returns `true` so real changes are never silently skipped.
 */
export function isDashboardDeployEligible(paths: readonly string[] | null): boolean {
  if (paths === null) return true;
  if (paths.length === 0) return false;
  for (const raw of paths) {
    const p = raw.replace(/\\/g, '/');
    if (!p.trim()) continue;
    if (PROD_ROOT_FILES.has(p)) return true;
    if (PROD_WORKSPACE_PREFIXES.some((prefix) => p.startsWith(prefix))) {
      if (!NON_PROD_PATTERNS.some((re) => re.test(p))) return true;
    }
  }
  return false;
}

export interface DeploymentRecord {
  id: number;
  sha: string;
  environment: string;
  latestStatus: string | null;
  createdAt: string;
}

/**
 * Selects the newest `github-pages` deployment whose latest status is `success`
 * and whose SHA is a valid ancestor of the target commit (R03).
 */
export function selectLastSuccessfulDeployment(
  deployments: readonly DeploymentRecord[],
  isAncestor: (sha: string) => boolean,
): DeploymentRecord | null {
  for (const d of deployments) {
    if (d.environment !== 'github-pages') continue;
    if (!SHA_RE.test(d.sha)) continue;
    if (d.latestStatus !== 'success') continue;
    if (!isAncestor(d.sha)) continue;
    return d;
  }
  return null;
}

export interface CdGateCheck {
  pagesEnabled: boolean;
  repository: string;
  eventName: string;
  targetSha?: string | undefined;
  mainTipSha?: string | undefined;
  workflowPath?: string | undefined;
  workflowRunConclusion?: string | undefined;
  workflowRunEvent?: string | undefined;
  workflowRunBranch?: string | undefined;
  workflowRunAttempt?: number | undefined;
  gateCheckConclusion?: string | undefined;
  ciWorkflowConclusion?: string | undefined;
  isTipOfMain?: boolean | undefined;
}

/**
 * Fail-closed guard for CD execution (COR-03 / R03).
 * Blocks external PR runs, failed/cancelled/missing CI runs, wrong workflows,
 * empty or stale main tip SHAs, and unverified manual dispatches.
 */
export function evaluateCdPreconditions(input: CdGateCheck): { ok: boolean; reason: string } {
  if (!input.pagesEnabled) return { ok: false, reason: 'BYETEVINN_PAGES_ENABLED is not true' };
  if (input.repository !== 'byetevinn/byetevinn') {
    return { ok: false, reason: `unexpected repository: ${input.repository}` };
  }
  if (input.mainTipSha !== undefined) {
    if (!SHA_RE.test(input.mainTipSha)) {
      return { ok: false, reason: 'main tip SHA is empty or invalid' };
    }
    if (input.targetSha && input.targetSha !== input.mainTipSha) {
      return { ok: false, reason: 'target SHA is behind origin/main (stale deploy blocked)' };
    }
  }
  if (input.isTipOfMain === false) {
    return { ok: false, reason: 'target SHA is behind origin/main (stale deploy blocked)' };
  }
  if (input.eventName === 'workflow_run') {
    if (input.workflowPath && input.workflowPath !== '.github/workflows/ci.yml') {
      return { ok: false, reason: `unexpected CI workflow path: ${input.workflowPath}` };
    }
    if (input.workflowRunEvent !== 'push') {
      return {
        ok: false,
        reason: `workflow_run event must be push, got ${input.workflowRunEvent}`,
      };
    }
    if (input.workflowRunBranch !== 'main') {
      return {
        ok: false,
        reason: `workflow_run branch must be main, got ${input.workflowRunBranch}`,
      };
    }
    if (input.workflowRunConclusion !== 'success') {
      return { ok: false, reason: `CI workflow_run conclusion is ${input.workflowRunConclusion}` };
    }
    if (input.workflowRunAttempt !== undefined && input.workflowRunAttempt < 1) {
      return { ok: false, reason: 'invalid CI workflow_run attempt' };
    }
  } else if (input.eventName === 'workflow_dispatch') {
    if (input.gateCheckConclusion !== 'success') {
      return { ok: false, reason: 'manual dispatch requires green gate check on target SHA' };
    }
    if (input.ciWorkflowConclusion !== undefined && input.ciWorkflowConclusion !== 'success') {
      return {
        ok: false,
        reason: `manual dispatch requires successful .github/workflows/ci.yml run (${input.ciWorkflowConclusion})`,
      };
    }
  } else {
    return { ok: false, reason: `unsupported CD trigger event: ${input.eventName}` };
  }
  return { ok: true, reason: 'cd-preconditions-satisfied' };
}

export interface CumulativeCdDecision {
  ok: boolean;
  eligible: boolean;
  baselineSha: string | null;
  reason: string;
}

export function evaluateCumulativeCd(input: {
  preconditions: CdGateCheck;
  lastSuccessfulSha: string | null;
  diffPathsSinceBaseline: readonly string[] | null;
  isReleaseTarget?: boolean;
}): CumulativeCdDecision {
  const pre = evaluateCdPreconditions(input.preconditions);
  if (!pre.ok) {
    return { ok: false, eligible: false, baselineSha: input.lastSuccessfulSha, reason: pre.reason };
  }
  if (!input.lastSuccessfulSha) {
    return {
      ok: true,
      eligible: true,
      baselineSha: null,
      reason: 'no-successful-deployment-baseline-rebuild',
    };
  }
  if (input.diffPathsSinceBaseline === null) {
    return {
      ok: true,
      eligible: true,
      baselineSha: input.lastSuccessfulSha,
      reason: 'unavailable-cumulative-diff-rebuild',
    };
  }
  if (input.isReleaseTarget) {
    return {
      ok: true,
      eligible: true,
      baselineSha: input.lastSuccessfulSha,
      reason: 'release-target-requires-verified-artifact',
    };
  }
  const eligible = isDashboardDeployEligible(input.diffPathsSinceBaseline);
  return {
    ok: true,
    eligible,
    baselineSha: input.lastSuccessfulSha,
    reason: eligible
      ? 'production-inputs-changed-since-last-success'
      : 'production-inputs-unchanged-since-last-success',
  };
}
