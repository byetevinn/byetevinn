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
    authorLogin: 'byetevinn',
    baseRef: 'main',
    baseSha: BASE,
    currentMainTipSha: BASE,
    headSha: HEAD,
    expectedHeadSha: HEAD,
    testedTreeSha: TREE,
    expectedTreeSha: TREE,
    mergeable: 'MERGEABLE',
    changedPaths: ['apps/dashboard/src/features/overview/Overview.tsx'],
    branchProtection: {
      strict: true,
      enforceAdmins: true,
      linear: true,
      requiredContexts: ['gate'],
    },
    ciRun: {
      id: 12345,
      workflowPath: '.github/workflows/ci.yml',
      headSha: HEAD,
      status: 'completed',
      conclusion: 'success',
      gateConclusion: 'success',
    },
    ...overrides,
  };
}

describe('deterministic merge guard (R01)', () => {
  it('allows normal internal PRs with --match-head-commit when all checks and protection pass', () => {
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

  it('requires review on renames touching trust-surface in either old or new path', () => {
    const res = evaluateMergeGuard(
      normalInput({
        changedPaths: ['docs/guides/setup.md', 'scripts/checks/renamed-check.ts'],
      }),
    );
    expect(res.status).toBe('REVIEW_REQUIRED');
    expect(res.trustPaths).toEqual(['scripts/checks/renamed-check.ts']);
  });

  it('never allows auto-merge for external/fork PRs', () => {
    const res = evaluateMergeGuard(normalInput({ isExternalPr: true }));
    expect(res.status).toBe('REVIEW_REQUIRED');
    expect(res.autoMergeAllowed).toBe(false);
    expect(res.command).toBeNull();
  });

  it.each([
    ['draft PR', { isDraft: true }],
    ['stale base', { currentMainTipSha: 'd'.repeat(40) }],
    ['moved headSha', { expectedHeadSha: 'e'.repeat(40) }],
    ['tree mismatch', { expectedTreeSha: 'f'.repeat(40) }],
    [
      'incomplete gate check',
      {
        ciRun: {
          id: 12345,
          workflowPath: '.github/workflows/ci.yml',
          headSha: HEAD,
          status: 'completed',
          conclusion: 'success',
          gateConclusion: 'failure',
        },
      },
    ],
    [
      'missing branch protection',
      {
        branchProtection: {
          strict: false,
          enforceAdmins: true,
          linear: true,
          requiredContexts: ['gate'],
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
