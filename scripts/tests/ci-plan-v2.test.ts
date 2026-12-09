import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { evaluateGate, requiredStepsForJob, type GateInput } from '../lib/ci-gate.ts';
import { computePlanDigest, parseAndVerifyPlan, type ClassificationPlan } from '../lib/ci-plan.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

const BASE = 'a'.repeat(40);
const HEAD = 'b'.repeat(40);
const TESTED = 'c'.repeat(40);
const TREE = 'd'.repeat(40);
const POLICY = 'e'.repeat(40);
const REPO = 'byetevinn/byetevinn';
const graph = buildWorkspaceGraph('.');

function makePlanV2(paths: string[]): ClassificationPlan {
  return classifyChanges(paths, graph, {
    baseSha: BASE,
    headSha: HEAD,
    testedSha: TESTED,
    testedTreeSha: TREE,
    policyRevision: POLICY,
    prNumber: 299,
    baseRef: 'main',
    repository: REPO,
    eventName: 'pull_request',
  });
}

function makeGateInput(plan: ClassificationPlan, overrides: Partial<GateInput> = {}): GateInput {
  return {
    isDraft: false,
    repository: REPO,
    eventName: 'pull_request',
    classifyResult: 'success',
    profile: plan.profile,
    planJson: JSON.stringify(plan),
    checkResult: 'success',
    e2eResult: plan.runE2e ? 'success' : 'skipped',
    runE2e: plan.runE2e,
    headSha: HEAD,
    baseSha: BASE,
    testedSha: TESTED,
    testedTreeSha: TREE,
    policyRevision: POLICY,
    runId: 999,
    runAttempt: 1,
    isExternalPr: false,
    gitVerify: {
      baseExists: true,
      headExists: true,
      mergeBaseOk: true,
      mergeParentsOk: true,
      testedTreeMatches: true,
    },
    jobResults: ['classify', ...plan.requiredChecks].map((name) => ({
      name,
      status: 'completed',
      conclusion: 'success',
      stepsExecuted: requiredStepsForJob(name, plan),
    })),
    ...overrides,
  };
}

describe('ClassificationPlan v2 strict contract & gate evidence (R02 / A02)', () => {
  it.each([
    ['reason', { reason: 'tampered' }],
    ['legacyMode', { legacyMode: 'governance' }],
    ['runDocsChecks', { runDocsChecks: false }],
    ['runRoadmapChecks', { runRoadmapChecks: false }],
    ['runAffectedChecks', { runAffectedChecks: false }],
    ['runFullSuite', { runFullSuite: false }],
    ['runNode22', { runNode22: false }],
    ['testedTreeSha', { testedTreeSha: 'f'.repeat(40) }],
    ['policyRevision', { policyRevision: 'f'.repeat(40) }],
    ['requiredChecks', { requiredChecks: ['check (node 24)'] }],
  ])('detects digest tampering when %s is mutated', (_field, mutation) => {
    const plan = makePlanV2(['packages/contracts/src/index.ts']);
    const tampered = { ...plan, ...mutation };
    expect(
      parseAndVerifyPlan(JSON.stringify(tampered), {
        repository: REPO,
        eventName: 'pull_request',
        headSha: HEAD,
        baseSha: BASE,
        testedSha: TESTED,
        testedTreeSha: TREE,
        policyRevision: POLICY,
      }).ok,
    ).toBe(false);
  });

  it('rejects semantically inconsistent plans even with recomputed digest', () => {
    const basePlan = makePlanV2(['docs/guides/setup.md']);
    const badFast = { ...basePlan, runNode22: true };
    badFast.planDigest = computePlanDigest(badFast);
    expect(
      parseAndVerifyPlan(JSON.stringify(badFast), {
        repository: REPO,
        headSha: HEAD,
        baseSha: BASE,
      }).ok,
    ).toBe(false);

    const bypassTested = { ...basePlan, testedSha: HEAD };
    bypassTested.planDigest = computePlanDigest(bypassTested);
    expect(
      parseAndVerifyPlan(JSON.stringify(bypassTested), {
        repository: REPO,
        headSha: HEAD,
        baseSha: BASE,
      }).ok,
    ).toBe(false);
  });

  it('rejects setup-only step, missing required job, wrong merge parents, and tree mismatch in gate', () => {
    const plan = makePlanV2(['apps/collector/src/collectors/github/commits.ts']);
    expect(evaluateGate(makeGateInput(plan)).ok).toBe(true);

    const setupOnly = evaluateGate(
      makeGateInput(plan, {
        jobResults: ['classify', ...plan.requiredChecks].map((name) => ({
          name,
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: ['Set up job'],
        })),
      }),
    );
    expect(setupOnly.ok).toBe(false);
    expect(setupOnly.reasons.join('\n')).toMatch(/missing required step/);

    const badParents = evaluateGate(
      makeGateInput(plan, {
        gitVerify: {
          baseExists: true,
          headExists: true,
          mergeBaseOk: true,
          mergeParentsOk: false,
          testedTreeMatches: true,
        },
      }),
    );
    expect(badParents.ok).toBe(false);

    const badTree = evaluateGate(
      makeGateInput(plan, {
        gitVerify: {
          baseExists: true,
          headExists: true,
          mergeBaseOk: true,
          mergeParentsOk: true,
          testedTreeMatches: false,
        },
      }),
    );
    expect(badTree.ok).toBe(false);
  });

  it('enforces static contract in real ci.yml and deploy-pages.yml (A01-A05)', () => {
    const root = resolve(import.meta.dirname, '..', '..');
    const ciYml = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
    expect(ciYml).toContain('.base-ci/scripts/checks/classify-ci.ts');
    expect(ciYml).toContain('.base-ci/scripts/checks/ci-gate.ts');
    expect(ciYml).toContain('silent candidate fallback disabled');
    expect(ciYml).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}");
    expect(ciYml).not.toContain('reuse_verified');
    expect(ciYml).not.toContain('REUSE_JSON');

    const cdYml = readFileSync(resolve(root, '.github/workflows/deploy-pages.yml'), 'utf8');
    expect(cdYml).toContain('release:');
    expect(cdYml).toContain('types: [published]');
    expect(cdYml).toContain('GITHUB_REF: ${{ github.ref }}');
    expect(cdYml).toContain('GITHUB_SHA: ${{ github.sha }}');
    expect(cdYml).toContain('scripts/checks/check-cd.ts');
    expect(cdYml).toContain('cancel-in-progress: false');
    expect(cdYml).toContain('Revalidar release e anti-regressão antes do upload');
    expect(cdYml).toContain(
      'Revalidar release e anti-regressão imediatamente antes de deploy-pages',
    );
    expect(cdYml).toContain('/tmp/artifact-manifest.sha256');
  });
});
