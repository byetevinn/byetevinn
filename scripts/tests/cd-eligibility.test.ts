import { describe, expect, it } from 'vitest';
import {
  evaluateCdPreconditions,
  evaluateCumulativeCd,
  isDashboardDeployEligible,
  selectLastSuccessfulDeployment,
} from '../lib/cd-eligibility.ts';

describe('CD eligibility & preconditions (COR-03)', () => {
  it('triggers deploy for real dashboard production inputs, dependencies, lockfile, root config, and CD workflow', () => {
    expect(isDashboardDeployEligible(['apps/dashboard/src/app/App.tsx'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/i18n/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/design/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/contracts/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['pnpm-lock.yaml'])).toBe(true);
    expect(isDashboardDeployEligible(['package.json'])).toBe(true);
    expect(isDashboardDeployEligible(['tsconfig.base.json'])).toBe(true);
    expect(isDashboardDeployEligible(['.github/workflows/deploy-pages.yml'])).toBe(true);
  });

  it('fails safe (eligible=true) when diff is null/unavailable, and skips docs/governance/data/collector/tests', () => {
    expect(isDashboardDeployEligible(null)).toBe(true);
    expect(isDashboardDeployEligible([])).toBe(false);
    expect(isDashboardDeployEligible(['docs/roadmap.md', 'README.md', 'CHANGELOG.md'])).toBe(false);
    expect(isDashboardDeployEligible(['generated/status.json'])).toBe(false);
    expect(isDashboardDeployEligible(['apps/collector/src/pipeline/runner.ts'])).toBe(false);
    expect(isDashboardDeployEligible(['apps/dashboard/tests/e2e/smoke.spec.ts'])).toBe(false);
    expect(
      isDashboardDeployEligible(['apps/dashboard/src/shared/lib/tests/app-version.test.ts']),
    ).toBe(false);
  });

  it('blocks workflow_run from PRs, failed/cancelled CI, stale SHAs, and unverified manual dispatches', () => {
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowRunEvent: 'pull_request',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
      }).ok,
    ).toBe(false);

    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'failure',
      }).ok,
    ).toBe(false);

    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        isTipOfMain: false,
      }).ok,
    ).toBe(false);

    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_dispatch',
        gateCheckConclusion: 'failure',
      }).ok,
    ).toBe(false);

    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        isTipOfMain: true,
      }).ok,
    ).toBe(true);
  });

  it('selects last successful ancestor deployment and evaluates cumulative diff (R03)', () => {
    const okSha = 'a'.repeat(40);
    const failedSha = 'b'.repeat(40);
    const selected = selectLastSuccessfulDeployment(
      [
        {
          id: 2,
          sha: failedSha,
          environment: 'github-pages',
          latestStatus: 'failure',
          createdAt: '2026-12-08T22:05:00Z',
        },
        {
          id: 1,
          sha: okSha,
          environment: 'github-pages',
          latestStatus: 'success',
          createdAt: '2026-12-08T22:00:00Z',
        },
      ],
      (sha) => sha === okSha || sha === failedSha,
    );
    expect(selected?.id).toBe(1);

    // Scenario: Commit A touched UI, Commit B touched docs -> cumulative diff includes UI -> deploy!
    const cumDeploy = evaluateCumulativeCd({
      preconditions: {
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        targetSha: 'c'.repeat(40),
        mainTipSha: 'c'.repeat(40),
      },
      lastSuccessfulSha: okSha,
      diffPathsSinceBaseline: ['apps/dashboard/src/app/App.tsx', 'docs/roadmap.md'],
    });
    expect(cumDeploy.ok).toBe(true);
    expect(cumDeploy.eligible).toBe(true);

    // No baseline -> conservative rebuild
    const noBaseline = evaluateCumulativeCd({
      preconditions: {
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
      },
      lastSuccessfulSha: null,
      diffPathsSinceBaseline: [],
    });
    expect(noBaseline.ok).toBe(true);
    expect(noBaseline.eligible).toBe(true);
  });
});
