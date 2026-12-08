import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { evaluateGate, requiredStepsForJob, type GateInput } from '../lib/ci-gate.ts';
import type { CiEventName, ClassificationPlan } from '../lib/ci-plan.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
const TESTED = 'c'.repeat(40);
const TREE = 'd'.repeat(40);
const POLICY = 'e'.repeat(40);
const REPO = 'byetevinn/byetevinn';
const graph = buildWorkspaceGraph('.');

function signedPlan(
  paths: string[],
  overrides: {
    baseSha?: string;
    headSha?: string;
    eventName?: CiEventName;
    repository?: string;
  } = {},
): ClassificationPlan {
  return classifyChanges(paths, graph, {
    baseSha: overrides.baseSha ?? BASE,
    headSha: overrides.headSha ?? HEAD,
    testedSha: TESTED,
    testedTreeSha: TREE,
    policyRevision: POLICY,
    prNumber: 291,
    baseRef: 'main',
    repository: overrides.repository ?? REPO,
    eventName: overrides.eventName ?? 'pull_request',
  });
}

function buildJobs(plan: ClassificationPlan) {
  return ['classify', ...plan.requiredChecks].map((name) => ({
    name,
    status: 'completed',
    conclusion: 'success',
    stepsExecuted: requiredStepsForJob(name, plan),
  }));
}

function baseInput(overrides: Partial<GateInput> = {}): GateInput {
  const plan = signedPlan(['packages/contracts/src/index.ts']);
  return {
    isDraft: false,
    repository: REPO,
    eventName: 'pull_request',
    classifyResult: 'success',
    profile: plan.profile,
    planJson: JSON.stringify(plan),
    checkResult: 'success',
    e2eResult: 'success',
    runE2e: plan.runE2e,
    headSha: HEAD,
    baseSha: BASE,
    testedSha: TESTED,
    testedTreeSha: TREE,
    policyRevision: POLICY,
    runId: 1001,
    runAttempt: 1,
    isExternalPr: false,
    gitVerify: {
      baseExists: true,
      headExists: true,
      mergeBaseOk: true,
      mergeParentsOk: true,
      testedTreeMatches: true,
    },
    jobResults: buildJobs(plan),
    ...overrides,
  };
}

describe('fail-closed CI gate (COR-01 / A02)', () => {
  it('blocks the exact synthetic audit bypass case (empty baseSha + external PR + unsigned runE2e=false)', () => {
    const res = evaluateGate({
      isDraft: false,
      classifyResult: 'success',
      profile: 'STANDARD',
      checkResult: 'success',
      e2eResult: 'skipped',
      runE2e: false,
      headSha: HEAD,
      baseSha: '',
      isExternalPr: true,
    });
    expect(res.ok).toBe(false);
    expect(res.autoMergeAllowed).toBe(false);
    expect(res.reasons.join('\n')).toMatch(/BASE SHA|missing classification plan/);
  });

  it('passes when authenticated plan and all required jobs/steps succeed for FULL, STANDARD, and FAST', () => {
    expect(evaluateGate(baseInput()).ok).toBe(true);

    const stdPlan = signedPlan(['apps/collector/src/collectors/github/commits.ts']);
    const stdRes = evaluateGate(
      baseInput({
        profile: stdPlan.profile,
        planJson: JSON.stringify(stdPlan),
        runE2e: stdPlan.runE2e,
        e2eResult: 'skipped',
        jobResults: buildJobs(stdPlan),
      }),
    );
    expect(stdRes.ok).toBe(true);
    expect(stdRes.autoMergeAllowed).toBe(true);

    const fastPlan = signedPlan(['docs/guides/setup.md']);
    const fastRes = evaluateGate(
      baseInput({
        profile: fastPlan.profile,
        planJson: JSON.stringify(fastPlan),
        runE2e: fastPlan.runE2e,
        e2eResult: 'skipped',
        jobResults: buildJobs(fastPlan),
      }),
    );
    expect(fastRes.ok).toBe(true);
  });

  it.each([
    ['draft PR', { isDraft: true }],
    ['invalid repository', { repository: 'bad-repo' }],
    ['unsupported event', { eventName: 'pull_request_target' }],
    ['invalid head SHA', { headSha: 'short' }],
    ['zero head SHA', { headSha: '0'.repeat(40) }],
    ['empty base SHA', { baseSha: '' }],
    ['zero base SHA on pull_request', { baseSha: '0'.repeat(40) }],
    ['base SHA equal to head SHA on pull_request', { baseSha: HEAD }],
    ['missing planJson', { planJson: null }],
    ['malformed planJson', { planJson: '{bad' }],
    ['missing jobResults', { jobResults: undefined }],
    ['missing gitVerify', { gitVerify: undefined }],
    ['classify failed', { classifyResult: 'failure' }],
    ['check failed', { checkResult: 'failure' }],
    ['check cancelled', { checkResult: 'cancelled' }],
    ['check skipped', { checkResult: 'skipped' }],
    ['e2e skipped when FULL', { e2eResult: 'skipped' }],
    [
      'missing base commit object in git',
      {
        gitVerify: {
          baseExists: false,
          headExists: true,
          mergeBaseOk: false,
          mergeParentsOk: true,
          testedTreeMatches: true,
        },
      },
    ],
    [
      'invalid merge-base',
      {
        gitVerify: {
          baseExists: true,
          headExists: true,
          mergeBaseOk: false,
          mergeParentsOk: true,
          testedTreeMatches: true,
        },
      },
    ],
    [
      'undefined mergeParentsOk on pull_request',
      {
        gitVerify: {
          baseExists: true,
          headExists: true,
          mergeBaseOk: true,
          testedTreeMatches: true,
        },
      },
    ],
  ])('rejects %s', (_label, overrides) => {
    const res = evaluateGate(baseInput(overrides));
    expect(res.ok).toBe(false);
    expect(res.reasons.length).toBeGreaterThan(0);
  });
});
