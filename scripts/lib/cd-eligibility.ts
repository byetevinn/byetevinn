const PROD_ROOT_FILES = new Set([
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'package.json',
  'tsconfig.base.json',
  '.github/workflows/deploy-pages.yml',
  'scripts/lib/cd-eligibility.ts',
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
 * Determines whether a set of changed paths on `main` requires a static dashboard Pages deploy.
 * Fail-safe: `null` (unavailable diff) returns `true` so real changes are never silently skipped.
 * Empty diff, docs, governance, generated data, collector-only, and test-only changes return `false`.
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

export interface CdGateCheck {
  pagesEnabled: boolean;
  repository: string;
  eventName: string;
  workflowRunConclusion?: string;
  workflowRunEvent?: string;
  workflowRunBranch?: string;
  gateCheckConclusion?: string;
  isTipOfMain?: boolean;
}

/**
 * Fail-closed guard for CD execution (COR-03).
 * Blocks external PR runs, failed/cancelled/missing CI runs, stale commits behind main, and unverified manual dispatches.
 */
export function evaluateCdPreconditions(input: CdGateCheck): { ok: boolean; reason: string } {
  if (!input.pagesEnabled) return { ok: false, reason: 'BYETEVINN_PAGES_ENABLED is not true' };
  if (input.repository !== 'byetevinn/byetevinn') {
    return { ok: false, reason: `unexpected repository: ${input.repository}` };
  }
  if (input.eventName === 'workflow_run') {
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
  } else if (input.eventName === 'workflow_dispatch') {
    if (input.gateCheckConclusion !== 'success') {
      return { ok: false, reason: `manual dispatch requires green gate check on target SHA` };
    }
  } else {
    return { ok: false, reason: `unsupported CD trigger event: ${input.eventName}` };
  }
  if (input.isTipOfMain === false) {
    return { ok: false, reason: 'target SHA is behind origin/main (stale deploy blocked)' };
  }
  return { ok: true, reason: 'cd-preconditions-satisfied' };
}
