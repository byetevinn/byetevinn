import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { evaluateGate, type GateInput } from '../lib/ci-gate.ts';
import { parseAndVerifyPlan, type ClassificationPlan } from '../lib/ci-plan.ts';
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
    jobResults: plan.requiredChecks.map((name) => ({
      name,
      status: 'completed',
      conclusion: 'success',
      stepsExecuted: ['checkout', 'run'],
    })),
    ...overrides,
  };
}

describe('ClassificationPlan v2 strict contract & gate evidence (R02)', () => {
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
    const parsed = parseAndVerifyPlan(JSON.stringify(tampered), {
      repository: REPO,
      eventName: 'pull_request',
      headSha: HEAD,
      baseSha: BASE,
      testedSha: TESTED,
      testedTreeSha: TREE,
      policyRevision: POLICY,
    });
    expect(parsed.ok).toBe(false);
  });

  it('rejects unknown fields, arrays, non-objects, and unsorted changedPaths', () => {
    const plan = makePlanV2(['apps/collector/src/cli/cli.ts', 'apps/dashboard/src/app/App.tsx']);
    const withUnknown = { ...plan, extraField: 1 };
    const unsorted = { ...plan, changedPaths: [...plan.changedPaths].reverse() };
    for (const raw of ['[]', 'null', JSON.stringify(withUnknown), JSON.stringify(unsorted)]) {
      expect(
        parseAndVerifyPlan(raw, {
          repository: REPO,
          headSha: HEAD,
          baseSha: BASE,
        }).ok,
      ).toBe(false);
    }
  });

  it('rejects missing required job, empty steps, wrong merge parents, and tree mismatch in gate', () => {
    const plan = makePlanV2(['apps/collector/src/collectors/github/commits.ts']);
    expect(evaluateGate(makeGateInput(plan)).ok).toBe(true);

    const missingNode22 = evaluateGate(
      makeGateInput(plan, {
        jobResults: [
          {
            name: 'check (node 24)',
            status: 'completed',
            conclusion: 'success',
            stepsExecuted: ['run'],
          },
        ],
      }),
    );
    expect(missingNode22.ok).toBe(false);
    expect(missingNode22.reasons.join('\n')).toMatch(
      /missing required job receipt: check \(node 22\)/,
    );

    const emptySteps = evaluateGate(
      makeGateInput(plan, {
        jobResults: plan.requiredChecks.map((name) => ({
          name,
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: [],
        })),
      }),
    );
    expect(emptySteps.ok).toBe(false);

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

  it('enforces static contract in real .github/workflows/ci.yml and deploy-pages.yml', () => {
    const root = resolve(import.meta.dirname, '..', '..');
    const ciYml = readFileSync(resolve(root, '.github/workflows/ci.yml'), 'utf8');
    expect(ciYml).toContain('.base-ci/scripts/checks/classify-ci.ts');
    expect(ciYml).toContain('.base-ci/scripts/checks/ci-gate.ts');
    expect(ciYml).toContain('silent candidate fallback disabled');
    expect(ciYml).toContain('needs.classify.outputs.tested_sha');

    const cdYml = readFileSync(resolve(root, '.github/workflows/deploy-pages.yml'), 'utf8');
    expect(cdYml).toContain('scripts/checks/check-cd.ts');
    expect(cdYml).toContain('cancel-in-progress: false');
    expect(cdYml).toContain('artifact-manifest.sha256');
  });
});
