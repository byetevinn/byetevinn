const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;

const TRUST_SURFACE_PATTERNS: readonly RegExp[] = [
  /^\.github\//,
  /^ops\//,
  /^\.husky\//,
  /^scripts\/(?:checks|lib|ops|publish|bench)\//,
  /^scripts\/tests\/(?!roadmap-v2\.test\.ts$).+/,
  /(?:^|\/)package\.json$/,
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig.*\.json|eslint\.config\..*|vitest\.config\..*|\.prettierrc.*|\.prettierignore|\.jscpd\.json|\.nvmrc|\.editorconfig)$/,
  /^AGENTS\.md$/,
  /^docs\/(?:quality|decisions)\//,
  /^docs\/governance\/(?!roadmap-(?:burnup|burndown)\.svg$).+/,
  /^packages\/(?:contracts|privacy|storage)\//,
  /^apps\/collector\/src\/publication\//,
];

const NON_TRUST_SAFE_ALLOWLIST: readonly RegExp[] = [
  /^docs\/(?:guides|architecture|data|design|product)\/.+\.md$/,
  /^docs\/roadmap\.md$/,
  /^docs\/governance\/roadmap-(?:burnup|burndown)\.svg$/,
  /^(?:README|README\.pt-BR|CHANGELOG|CONTRIBUTING|SECURITY)\.md$/,
  /^LICENSE$/,
  /^analytics\/README(?:\.pt-BR)?\.md$/,
  /^scripts\/(?:render|diagnostics|roadmap)\/.+/,
  /^scripts\/tests\/roadmap-v2\.test\.ts$/,
  /^apps\/dashboard\/(?!package\.json$).+/,
  /^apps\/collector\/src\/(?!publication\/).+/,
  /^apps\/collector\/tests\/.+/,
  /^packages\/(?:design|i18n|github-client|metrics|svg-renderer)\/(?!package\.json$).+/,
];

/**
 * Conservative trust-surface predicate for the deterministic merge guard (R01 / A02).
 * Unknown paths are treated as critical (`true`).
 */
export function isTrustSurfacePath(rawPath: string): boolean {
  const p = rawPath.replace(/\\/g, '/').trim();
  if (!p || /[\r\n\0]/.test(p)) return true;
  if (TRUST_SURFACE_PATTERNS.some((re) => re.test(p))) return true;
  if (NON_TRUST_SAFE_ALLOWLIST.some((re) => re.test(p))) return false;
  return true;
}

export interface MergeGuardInput {
  repository: string;
  prNumber: number;
  prState: string;
  isDraft: boolean;
  isExternalPr: boolean;
  headRepoFullName: string | null;
  authorLogin: string;
  baseRef: string;
  baseSha: string;
  currentMainTipSha: string;
  headSha: string;
  expectedHeadSha?: string | undefined;
  testedTreeSha: string | null | undefined;
  expectedTreeSha?: string | undefined;
  mergeParentsVerified: boolean;
  mergeable: string;
  changedPaths: readonly string[] | null;
  branchProtection: {
    strict: boolean;
    enforceAdmins: boolean;
    linear: boolean;
    requiredContexts: readonly string[];
    gateAppId: number | null;
  };
  ciRun: {
    id: number | null;
    attempt: number | null;
    workflowPath: string | null;
    headSha: string | null;
    status: string | null;
    conclusion: string | null;
    gateConclusion: string | null;
    requiredJobsAndStepsOk: boolean;
    testedTreeBoundToRun: boolean;
  };
  allowedAuthors?: readonly string[] | undefined;
}

export type MergeGuardStatus = 'READY_TO_MERGE' | 'REVIEW_REQUIRED' | 'BLOCKED';

export interface MergeGuardResult {
  status: MergeGuardStatus;
  mergeAllowed: boolean;
  autoMergeAllowed: boolean;
  trustPaths: string[];
  reasons: string[];
  command: string | null;
  metadata: {
    repository: string;
    prNumber: number;
    baseSha: string;
    currentMainTipSha: string;
    headSha: string;
    testedTreeSha: string | null;
    ciRunId: number | null;
    ciRunAttempt: number | null;
  };
}

function isNonZeroSha(v: string | null | undefined): v is string {
  return typeof v === 'string' && SHA_RE.test(v) && !ZERO_SHA.test(v);
}

/**
 * Deterministic merge guard (R01 / A02).
 * Never emits `READY_TO_MERGE` without proven base/head/merge-tree, exact head repo identity,
 * gate app_id 15368 protection, and verified CI run/attempt/jobs/steps.
 */
export function evaluateMergeGuard(input: MergeGuardInput): MergeGuardResult {
  const reasons: string[] = [];
  const allowedAuthors = new Set(input.allowedAuthors ?? ['byetevinn']);
  const isInternalRepo = input.headRepoFullName === 'byetevinn/byetevinn' && !input.isExternalPr;

  if (input.repository !== 'byetevinn/byetevinn') {
    reasons.push(`unexpected repository: ${input.repository}`);
  }
  if (input.prState !== 'OPEN')
    reasons.push(`PR #${input.prNumber} is not OPEN (${input.prState})`);
  if (input.isDraft) reasons.push(`PR #${input.prNumber} is a draft`);
  if (input.baseRef !== 'main') reasons.push(`PR baseRef must be main, got ${input.baseRef}`);
  if (!isNonZeroSha(input.baseSha) || !isNonZeroSha(input.currentMainTipSha)) {
    reasons.push('invalid baseSha or currentMainTipSha');
  } else if (input.baseSha !== input.currentMainTipSha) {
    reasons.push(
      `stale base: PR baseSha (${input.baseSha}) != main tip (${input.currentMainTipSha})`,
    );
  }
  if (!isNonZeroSha(input.headSha)) {
    reasons.push(`invalid headSha: ${input.headSha}`);
  } else if (input.expectedHeadSha && input.expectedHeadSha !== input.headSha) {
    reasons.push(`headSha moved: expected ${input.expectedHeadSha}, got ${input.headSha}`);
  }
  if (!isNonZeroSha(input.testedTreeSha)) {
    reasons.push('missing or invalid tested merge tree SHA');
  } else if (input.expectedTreeSha && input.expectedTreeSha !== input.testedTreeSha) {
    reasons.push(`tree mismatch: expected ${input.expectedTreeSha}, got ${input.testedTreeSha}`);
  }
  if (!input.mergeParentsVerified) {
    reasons.push('merge commit parents do not match PR baseSha and headSha');
  }
  if (!allowedAuthors.has(input.authorLogin)) {
    reasons.push(`author "${input.authorLogin}" is not in internal allowlist`);
  }
  if (input.mergeable !== 'MERGEABLE') reasons.push(`PR mergeable state is ${input.mergeable}`);

  const bp = input.branchProtection;
  if (
    !bp.strict ||
    !bp.enforceAdmins ||
    !bp.linear ||
    !bp.requiredContexts.includes('gate') ||
    bp.gateAppId !== 15368
  ) {
    reasons.push(
      'main branch protection invariant missing (strict/enforce_admins/linear/gate@15368)',
    );
  }

  const ci = input.ciRun;
  if (!ci.id || !ci.attempt || ci.attempt < 1 || ci.workflowPath !== '.github/workflows/ci.yml') {
    reasons.push(`expected .github/workflows/ci.yml run/attempt, got ${ci.workflowPath ?? 'none'}`);
  }
  if (ci.headSha !== input.headSha) {
    reasons.push(`CI run headSha (${ci.headSha ?? 'none'}) != PR headSha (${input.headSha})`);
  }
  if (
    ci.status !== 'completed' ||
    ci.conclusion !== 'success' ||
    ci.gateConclusion !== 'success' ||
    !ci.requiredJobsAndStepsOk
  ) {
    reasons.push(
      `CI/gate/jobs/steps incomplete or failed (status=${ci.status ?? 'none'}, conclusion=${ci.conclusion ?? 'none'}, gate=${ci.gateConclusion ?? 'none'}, stepsOk=${String(ci.requiredJobsAndStepsOk)})`,
    );
  }

  const changed = input.changedPaths;
  const trustPaths =
    changed === null || changed.length === 0
      ? ['<unavailable-or-empty-diff>']
      : [...new Set(changed.filter((p) => isTrustSurfacePath(p)))].sort();

  const unprovenRunBinding = !ci.testedTreeBoundToRun;
  const reviewRequired = !isInternalRepo || trustPaths.length > 0 || unprovenRunBinding;
  if (!isInternalRepo) {
    reasons.push(
      `external or non-matching head repository (${input.headRepoFullName ?? 'unknown'}) requires independent review`,
    );
  }
  if (trustPaths.length > 0) {
    reasons.push(
      `trust-surface or unknown paths require independent review: ${trustPaths.join(', ')}`,
    );
  }
  if (unprovenRunBinding) {
    reasons.push(
      'tested merge-tree cannot be unambiguously bound to CI run/attempt without run receipt (conservative REVIEW_REQUIRED)',
    );
  }

  const metadata = {
    repository: input.repository,
    prNumber: input.prNumber,
    baseSha: input.baseSha,
    currentMainTipSha: input.currentMainTipSha,
    headSha: input.headSha,
    testedTreeSha: input.testedTreeSha ?? null,
    ciRunId: ci.id,
    ciRunAttempt: ci.attempt,
  };

  if (reviewRequired) {
    return {
      status: 'REVIEW_REQUIRED',
      mergeAllowed: false,
      autoMergeAllowed: false,
      trustPaths,
      reasons,
      command: null,
      metadata,
    };
  }
  if (reasons.length > 0) {
    return {
      status: 'BLOCKED',
      mergeAllowed: false,
      autoMergeAllowed: false,
      trustPaths,
      reasons,
      command: null,
      metadata,
    };
  }
  return {
    status: 'READY_TO_MERGE',
    mergeAllowed: true,
    autoMergeAllowed: true,
    trustPaths: [],
    reasons: [],
    command: `gh pr merge ${input.prNumber} --squash --match-head-commit ${input.headSha} --delete-branch`,
    metadata,
  };
}
