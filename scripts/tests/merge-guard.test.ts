import { describe, expect, it } from 'vitest';
import {
  evaluateMergeGuard,
  isTrustSurfacePath,
  type MergeGuardInput,
} from '../lib/merge-guard.ts';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const TREE = 'c'.repeat(40);

function normalInput(overrides: Partial<MergeGuardInput> = {}): MergeGuardInput {
  return {
    repository: 'byetevinn/byetevinn',
    prNumber: 300,
    prState: 'OPEN',
    isDraft: false,
    isExternalPr: false,
    headRepoFullName: 'byetevinn/byetevinn',
    authorLogin: 'byetevinn',
    baseRef: 'main',
    baseSha: BASE,
    currentMainTipSha: BASE,
    headSha: HEAD,
    expectedHeadSha: HEAD,
    testedTreeSha: TREE,
    expectedTreeSha: TREE,
    mergeParentsVerified: true,
    mergeable: 'MERGEABLE',
    changedPaths: ['apps/dashboard/src/features/overview/Overview.tsx'],
    branchProtection: {
      strict: true,
      enforceAdmins: true,
      linear: true,
      requiredContexts: ['gate'],
      gateAppId: 15368,
    },
    ciRun: {
      id: 12345,
      attempt: 1,
      workflowPath: '.github/workflows/ci.yml',
      headSha: HEAD,
      status: 'completed',
      conclusion: 'success',
      gateConclusion: 'success',
      requiredJobsAndStepsOk: true,
      testedTreeBoundToRun: true,
    },
    ...overrides,
  };
}

describe('deterministic merge guard (R01 / A02)', () => {
  it('allows normal internal PRs with --match-head-commit when all checks, tree, and protection pass', () => {
    const res = evaluateMergeGuard(normalInput());
    expect(res.status).toBe('READY_TO_MERGE');
    expect(res.mergeAllowed).toBe(true);
    expect(res.autoMergeAllowed).toBe(true);
    expect(res.command).toBe(
      `gh pr merge 300 --squash --match-head-commit ${HEAD} --delete-branch`,
    );
  });

  it.each([
    '.github/workflows/ci.yml',
    '.husky/pre-commit',
    'ops/workflows/private-collect-publish.yml',
    'scripts/checks/ci-gate.ts',
    'scripts/lib/ci-plan.ts',
    'scripts/ops/merge-guard.ts',
    'package.json',
    'apps/dashboard/package.json',
    'pnpm-lock.yaml',
    'AGENTS.md',
    'docs/quality/ci-cd-policy.md',
    'packages/contracts/src/index.ts',
    'apps/collector/src/publication/seal.ts',
    'unrecognized/new-top-level-file.txt',
  ])('marks %s as trust-surface/critical and requires independent review', (path) => {
    expect(isTrustSurfacePath(path)).toBe(true);
    const res = evaluateMergeGuard(normalInput({ changedPaths: [path] }));
    expect(res.status).toBe('REVIEW_REQUIRED');
    expect(res.mergeAllowed).toBe(false);
    expect(res.autoMergeAllowed).toBe(false);
    expect(res.command).toBeNull();
    expect(res.trustPaths).toContain(path);
  });

  it('requires review on renames touching trust-surface and external or mismatched headRepoFullName', () => {
    const rename = evaluateMergeGuard(
      normalInput({ changedPaths: ['docs/guides/setup.md', 'scripts/checks/renamed-check.ts'] }),
    );
    expect(rename.status).toBe('REVIEW_REQUIRED');

    const ext = evaluateMergeGuard(normalInput({ isExternalPr: true }));
    expect(ext.status).toBe('REVIEW_REQUIRED');
    expect(ext.autoMergeAllowed).toBe(false);

    const otherRepo = evaluateMergeGuard(normalInput({ headRepoFullName: 'other/byetevinn' }));
    expect(otherRepo.status).toBe('REVIEW_REQUIRED');
    expect(otherRepo.autoMergeAllowed).toBe(false);

    const unboundTree = evaluateMergeGuard(
      normalInput({
        ciRun: {
          id: 12345,
          attempt: 1,
          workflowPath: '.github/workflows/ci.yml',
          headSha: HEAD,
          status: 'completed',
          conclusion: 'success',
          gateConclusion: 'success',
          requiredJobsAndStepsOk: true,
          testedTreeBoundToRun: false,
        },
      }),
    );
    expect(unboundTree.status).toBe('REVIEW_REQUIRED');
    expect(unboundTree.command).toBeNull();
    expect(unboundTree.autoMergeAllowed).toBe(false);
  });

  it.each([
    ['draft PR', { isDraft: true }],
    ['stale base', { currentMainTipSha: 'd'.repeat(40) }],
    ['moved headSha', { expectedHeadSha: 'e'.repeat(40) }],
    ['missing testedTreeSha', { testedTreeSha: null }],
    ['unverified merge parents', { mergeParentsVerified: false }],
    ['tree mismatch', { expectedTreeSha: 'f'.repeat(40) }],
    [
      'wrong gate app_id',
      {
        branchProtection: {
          strict: true,
          enforceAdmins: true,
          linear: true,
          requiredContexts: ['gate'],
          gateAppId: 99999,
        },
      },
    ],
    [
      'incomplete steps in CI run',
      {
        ciRun: {
          id: 12345,
          attempt: 1,
          workflowPath: '.github/workflows/ci.yml',
          headSha: HEAD,
          status: 'completed',
          conclusion: 'success',
          gateConclusion: 'success',
          requiredJobsAndStepsOk: false,
          testedTreeBoundToRun: true,
        },
      },
    ],
  ])('blocks normal PR on %s', (_label, overrides) => {
    const res = evaluateMergeGuard(normalInput(overrides));
    expect(res.status).toBe('BLOCKED');
    expect(res.mergeAllowed).toBe(false);
    expect(res.command).toBeNull();
  });
});
