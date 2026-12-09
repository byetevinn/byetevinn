import { describe, expect, it } from 'vitest';
import {
  detectRunProfileFromRun,
  evaluateCheckpointCount,
  isGenuineFullRun,
  type MainCommitHistoryEntry,
  type MainWorkflowRunSnapshot,
} from '../lib/ci-checkpoint.ts';

function makeRun(overrides: Partial<MainWorkflowRunSnapshot> = {}): MainWorkflowRunSnapshot {
  return {
    id: 100,
    attempt: 1,
    path: '.github/workflows/ci.yml',
    headSha: 'a'.repeat(40),
    headBranch: 'main',
    event: 'push',
    status: 'completed',
    conclusion: 'success',
    jobs: [
      {
        name: 'classify',
        status: 'completed',
        conclusion: 'success',
        stepsExecuted: ['Classify repository changes'],
      },
      {
        name: 'check (node 22)',
        status: 'completed',
        conclusion: 'success',
        stepsExecuted: ['Checkout tested SHA and verify tree', 'Run pnpm check:full'],
      },
      {
        name: 'check (node 24)',
        status: 'completed',
        conclusion: 'success',
        stepsExecuted: ['Checkout tested SHA and verify tree', 'Run pnpm check:full'],
      },
      {
        name: 'e2e (dashboard smoke)',
        status: 'completed',
        conclusion: 'success',
        stepsExecuted: [
          'Checkout tested SHA and verify tree',
          'Run pnpm build (fixture)',
          'Run pnpm test:e2e',
        ],
      },
      {
        name: 'gate',
        status: 'completed',
        conclusion: 'success',
        stepsExecuted: ['Evaluate fail-closed gate'],
      },
    ],
    ...overrides,
  };
}

describe('true checkpoint detection and counter (A03 / A04)', () => {
  it('distinguishes genuine FULL from STANDARD UI (both have Node 22, Node 24, and E2E)', () => {
    expect(isGenuineFullRun(makeRun())).toBe(true);

    const stdUiRun = makeRun({
      jobs: [
        {
          name: 'check (node 22)',
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: ['Run pnpm test:affected'],
        },
        {
          name: 'check (node 24)',
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: ['Run pnpm check:affected'],
        },
        {
          name: 'e2e (dashboard smoke)',
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: ['Run pnpm test:e2e:affected'],
        },
        {
          name: 'gate',
          status: 'completed',
          conclusion: 'success',
          stepsExecuted: ['Evaluate fail-closed gate'],
        },
      ],
    });
    expect(isGenuineFullRun(stdUiRun)).toBe(false);
    expect(detectRunProfileFromRun(stdUiRun)).toEqual({
      profile: 'STANDARD',
      fullCiSuccess: false,
      anyCiSuccess: true,
    });
  });

  it('counts 5th STANDARD including current commit, ignores FAST, and does not reset on failed FULL', () => {
    const history: MainCommitHistoryEntry[] = [
      { sha: 's5', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 'f2', profile: 'FAST', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 's4', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 'failed-full', profile: 'FULL', fullCiSuccess: false, anyCiSuccess: false },
      { sha: 's3', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 's2', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 'f1', profile: 'FAST', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 's1', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 'full-ok', profile: 'FULL', fullCiSuccess: true, anyCiSuccess: true },
    ];
    const cp = evaluateCheckpointCount(history);
    expect(cp.checkpointDue).toBe(true);
    expect(cp.standardCount).toBe(5);
    expect(cp.lastFullSha).toBe('full-ok');
    expect(cp.lastVerifiedMainSha).toBe('f2');

    // After s5 passes FULL, next commit (s6) is not due
    const afterFull: MainCommitHistoryEntry[] = [
      { sha: 's6', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: false },
      { sha: 's5', profile: 'FULL', fullCiSuccess: true, anyCiSuccess: true },
      ...history.slice(1),
    ];
    const cpAfter = evaluateCheckpointCount(afterFull);
    expect(cpAfter.checkpointDue).toBe(false);
    expect(cpAfter.standardCount).toBe(1);
    expect(cpAfter.lastFullSha).toBe('s5');
  });

  it('falls back conservatively to checkpointDue when baseline history is missing or has UNKNOWN intermediate commit', () => {
    const cp = evaluateCheckpointCount([
      { sha: 'c1', profile: 'FAST', fullCiSuccess: false, anyCiSuccess: true },
    ]);
    expect(cp.checkpointDue).toBe(true);
    expect(cp.lastFullSha).toBeNull();

    const withUnknown = evaluateCheckpointCount([
      { sha: 's2', profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true },
      { sha: 'unk', profile: 'UNKNOWN', fullCiSuccess: false, anyCiSuccess: false },
      { sha: 'full-ok', profile: 'FULL', fullCiSuccess: true, anyCiSuccess: true },
    ]);
    expect(withUnknown.checkpointDue).toBe(true);
    expect(withUnknown.reason).toBe('unknown-intermediate-commit-forces-full');
  });
});
