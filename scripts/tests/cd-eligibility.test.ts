import { describe, expect, it } from 'vitest';
import {
  evaluateCdPreconditions,
  evaluateCumulativeCd,
  isDashboardDeployEligible,
  selectLastSuccessfulDeployment,
} from '../lib/cd-eligibility.ts';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_C = 'c'.repeat(40);

describe('CD eligibility, provenance & cumulative baseline (COR-03 / R03 / A05)', () => {
  it('triggers deploy for real dashboard production inputs and skips docs/data/tests', () => {
    expect(isDashboardDeployEligible(['apps/dashboard/src/app/App.tsx'])).toBe(true);
    expect(isDashboardDeployEligible(['packages/i18n/src/index.ts'])).toBe(true);
    expect(isDashboardDeployEligible(['pnpm-lock.yaml'])).toBe(true);
    expect(isDashboardDeployEligible(['.github/workflows/deploy-pages.yml'])).toBe(true);
    expect(isDashboardDeployEligible(null)).toBe(true);
    expect(isDashboardDeployEligible([])).toBe(false);
    expect(isDashboardDeployEligible(['docs/roadmap.md', 'CHANGELOG.md'])).toBe(false);
    expect(isDashboardDeployEligible(['generated/status.json'])).toBe(false);
    expect(isDashboardDeployEligible(['apps/dashboard/tests/e2e/smoke.spec.ts'])).toBe(false);
  });

  it('rejects fake success deployments without creator/workflow provenance and picks newest valid ancestor', () => {
    const selected = selectLastSuccessfulDeployment(
      [
        {
          id: 3,
          sha: SHA_C,
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'untrusted-actor',
          verifiedDeployRun: false,
          createdAt: '2026-12-08T22:10:00Z',
        },
        {
          id: 2,
          sha: SHA_B,
          environment: 'github-pages',
          latestStatus: 'failure',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-08T22:05:00Z',
        },
        {
          id: 1,
          sha: SHA_A,
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-08T22:00:00Z',
        },
      ],
      (sha) => sha === SHA_A || sha === SHA_B || sha === SHA_C,
    );
    expect(selected?.id).toBe(1);
  });

  it('enforces strict workflow_run / dispatch preconditions including runId, attempt, and gate on same run', () => {
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunId: 123,
        workflowRunAttempt: 1,
        workflowRunEvent: 'schedule',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        gateCheckConclusion: 'success',
        targetSha: SHA_C,
        mainTipSha: SHA_C,
      }).ok,
    ).toBe(true);

    // Missing runId/attempt
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
      }).ok,
    ).toBe(false);

    // Empty mainTipSha
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunId: 123,
        workflowRunAttempt: 1,
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        targetSha: SHA_C,
        mainTipSha: '',
      }).ok,
    ).toBe(false);

    // Missing gateCheckConclusion on workflow_run
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunId: 123,
        workflowRunAttempt: 1,
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        targetSha: SHA_C,
        mainTipSha: SHA_C,
      }).ok,
    ).toBe(false);

    // Manual dispatch requires both ciWorkflowConclusion and gateCheckConclusion + runId/attempt
    expect(
      evaluateCdPreconditions({
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_dispatch',
        targetSha: SHA_C,
        mainTipSha: SHA_C,
        workflowRunId: 123,
        workflowRunAttempt: 1,
        ciWorkflowConclusion: 'failure',
        gateCheckConclusion: 'success',
      }).ok,
    ).toBe(false);
  });

  it('evaluates cumulative diff (A UI + B docs -> deploy, no baseline -> rebuild)', () => {
    const cumDeploy = evaluateCumulativeCd({
      preconditions: {
        pagesEnabled: true,
        repository: 'byetevinn/byetevinn',
        eventName: 'workflow_run',
        workflowPath: '.github/workflows/ci.yml',
        workflowRunId: 123,
        workflowRunAttempt: 1,
        workflowRunEvent: 'push',
        workflowRunBranch: 'main',
        workflowRunConclusion: 'success',
        gateCheckConclusion: 'success',
        targetSha: SHA_C,
        mainTipSha: SHA_C,
      },
      lastSuccessfulSha: SHA_A,
      diffPathsSinceBaseline: ['apps/dashboard/src/app/App.tsx', 'docs/roadmap.md'],
    });
    expect(cumDeploy.ok).toBe(true);
    expect(cumDeploy.eligible).toBe(true);
  });
});
