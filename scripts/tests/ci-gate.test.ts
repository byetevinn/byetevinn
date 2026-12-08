import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { evaluateGate, type GateInput } from '../lib/ci-gate.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

function baseInput(overrides: Partial<GateInput> = {}): GateInput {
  return {
    isDraft: false,
    classifyResult: 'success',
    profile: 'FULL',
    checkResult: 'success',
    e2eResult: 'success',
    runE2e: true,
    headSha: HEAD,
    baseSha: BASE,
    isExternalPr: false,
    ...overrides,
  };
}

describe('fail-closed CI gate', () => {
  it('passes when all required jobs succeed for FULL, STANDARD, and FAST', () => {
    expect(evaluateGate(baseInput()).ok).toBe(true);
    expect(
      evaluateGate(baseInput({ profile: 'STANDARD', runE2e: false, e2eResult: 'skipped' })).ok,
    ).toBe(true);
    expect(
      evaluateGate(baseInput({ profile: 'FAST', runE2e: false, e2eResult: 'skipped' })).ok,
    ).toBe(true);
  });

  it.each([
    ['draft PR', { isDraft: true }],
    ['invalid head SHA', { headSha: 'short' }],
    ['classify failed', { classifyResult: 'failure' }],
    ['classify cancelled', { classifyResult: 'cancelled' }],
    ['invalid profile', { profile: 'DRAFT' }],
    ['check failed', { checkResult: 'failure' }],
    ['check cancelled', { checkResult: 'cancelled' }],
    ['check skipped', { checkResult: 'skipped' }],
    ['e2e skipped when FULL', { profile: 'FULL', e2eResult: 'skipped' }],
    ['e2e skipped when runE2e=true', { profile: 'STANDARD', runE2e: true, e2eResult: 'skipped' }],
    ['e2e failed on FAST', { profile: 'FAST', runE2e: false, e2eResult: 'failure' }],
    ['e2e cancelled on FAST', { profile: 'FAST', runE2e: false, e2eResult: 'cancelled' }],
  ])('rejects %s', (_label, overrides) => {
    const res = evaluateGate(baseInput(overrides));
    expect(res.ok).toBe(false);
    expect(res.reasons.length).toBeGreaterThan(0);
  });

  it('forces FULL and requires E2E when classifier or gate itself is modified', () => {
    const graph = buildWorkspaceGraph('.');
    const plan = classifyChanges(['scripts/checks/classify-ci.ts'], graph);
    expect(plan.profile).toBe('FULL');
    expect(
      evaluateGate(
        baseInput({
          profile: plan.profile,
          runE2e: plan.runE2e,
          e2eResult: 'skipped',
        }),
      ).ok,
    ).toBe(false);
  });
});
