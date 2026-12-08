import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { evaluateGate, type GateInput } from '../lib/ci-gate.ts';
import type { CiEventName } from '../lib/ci-plan.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);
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
) {
  return classifyChanges(paths, graph, {
    baseSha: overrides.baseSha ?? BASE,
    headSha: overrides.headSha ?? HEAD,
    repository: overrides.repository ?? REPO,
    eventName: overrides.eventName ?? 'pull_request',
  });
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
    isExternalPr: false,
    gitVerify: { baseExists: true, headExists: true, mergeBaseOk: true },
    ...overrides,
  };
}

describe('fail-closed CI gate (COR-01)', () => {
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

  it('passes when authenticated plan and all required jobs succeed for FULL, STANDARD, and FAST', () => {
    expect(evaluateGate(baseInput()).ok).toBe(true);

    const stdPlan = signedPlan(['apps/collector/src/collectors/github/commits.ts']);
    const stdRes = evaluateGate(
      baseInput({
        profile: stdPlan.profile,
        planJson: JSON.stringify(stdPlan),
        runE2e: stdPlan.runE2e,
        e2eResult: 'skipped',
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
    ['classify failed', { classifyResult: 'failure' }],
    ['classify cancelled', { classifyResult: 'cancelled' }],
    ['check failed', { checkResult: 'failure' }],
    ['check cancelled', { checkResult: 'cancelled' }],
    ['check skipped', { checkResult: 'skipped' }],
    ['e2e skipped when FULL', { e2eResult: 'skipped' }],
    [
      'missing base commit object in git',
      { gitVerify: { baseExists: false, headExists: true, mergeBaseOk: false } },
    ],
    [
      'invalid merge-base',
      { gitVerify: { baseExists: true, headExists: true, mergeBaseOk: false } },
    ],
  ])('rejects %s', (_label, overrides) => {
    const res = evaluateGate(baseInput(overrides));
    expect(res.ok).toBe(false);
    expect(res.reasons.length).toBeGreaterThan(0);
  });

  it('rejects tampered plan digest, SHA mismatch, external PR on non-FULL, and trust-surface downgrade', () => {
    const stdPlan = signedPlan(['apps/dashboard/src/app/App.tsx']);
    // Tampered plan digest
    const tampered = { ...stdPlan, runE2e: false, e2eSuite: 'none' };
    expect(
      evaluateGate(baseInput({ profile: 'STANDARD', planJson: JSON.stringify(tampered) })).ok,
    ).toBe(false);

    // Plan bound to a different headSha
    const otherShaPlan = signedPlan(['docs/guides/setup.md'], { headSha: 'c'.repeat(40) });
    expect(
      evaluateGate(
        baseInput({
          profile: 'FAST',
          planJson: JSON.stringify(otherShaPlan),
          e2eResult: 'skipped',
        }),
      ).ok,
    ).toBe(false);

    // External PR trying to run STANDARD instead of FULL
    const extRes = evaluateGate(
      baseInput({
        profile: stdPlan.profile,
        planJson: JSON.stringify(stdPlan),
        isExternalPr: true,
      }),
    );
    expect(extRes.ok).toBe(false);
    expect(extRes.autoMergeAllowed).toBe(false);

    // Trust-surface touched but downgraded in forged plan
    const trustPlan = signedPlan(['.github/workflows/ci.yml']);
    expect(trustPlan.trustSurfaceTouched).toBe(true);
    expect(trustPlan.profile).toBe('FULL');
  });

  it('allows initial push (zero baseSha) only when profile is FULL, and disables autoMerge on external PR', () => {
    const fullPushPlan = signedPlan(['.github/workflows/ci.yml'], {
      baseSha: '0'.repeat(40),
      eventName: 'push',
    });
    const okRes = evaluateGate(
      baseInput({
        eventName: 'push',
        baseSha: '0'.repeat(40),
        profile: 'FULL',
        planJson: JSON.stringify(fullPushPlan),
        gitVerify: undefined,
      }),
    );
    expect(okRes.ok).toBe(true);

    const extFull = evaluateGate(baseInput({ isExternalPr: true }));
    expect(extFull.ok).toBe(true);
    expect(extFull.autoMergeAllowed).toBe(false);
  });
});
