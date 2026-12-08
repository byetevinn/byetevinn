import { describe, expect, it } from 'vitest';
import {
  evaluateCheckpointCount,
  evaluateMainReuse,
  type MainCommitHistoryEntry,
  type MainReuseInput,
} from '../lib/ci-reuse.ts';

const HEAD = 'a'.repeat(40);
const PR_HEAD = 'b'.repeat(40);
const TREE = 'c'.repeat(40);
const POLICY = 'd'.repeat(40);

function baseReuseInput(overrides: Partial<MainReuseInput> = {}): MainReuseInput {
  return {
    eventName: 'push',
    headSha: HEAD,
    mainTreeSha: TREE,
    mainPolicyRevision: POLICY,
    profile: 'STANDARD',
    trustSurfaceTouched: false,
    isReleaseCommit: false,
    checkpointDue: false,
    unverifiedIntermediateCommits: 0,
    associatedPr: {
      number: 305,
      state: 'MERGED',
      baseRefName: 'main',
      headSha: PR_HEAD,
      mergeCommitSha: HEAD,
      isCrossRepository: false,
    },
    prCiRun: {
      id: 55555,
      attempt: 1,
      workflowPath: '.github/workflows/ci.yml',
      status: 'completed',
      conclusion: 'success',
      headSha: PR_HEAD,
      testedTreeSha: TREE,
      policyRevision: POLICY,
      profile: 'STANDARD',
      requiredChecksSucceeded: true,
    },
    ...overrides,
  };
}

describe('PR -> main reuse and real checkpoint counter (R04)', () => {
  it('reuses PR validation on squash merge when tree, policy, PR, and CI run match', () => {
    const res = evaluateMainReuse(baseReuseInput());
    expect(res.ok).toBe(true);
    expect(res.prNumber).toBe(305);
    expect(res.prRunId).toBe(55555);
  });

  it.each([
    ['tree mismatch', { mainTreeSha: 'e'.repeat(40) }],
    ['policy revision mismatch', { mainPolicyRevision: 'e'.repeat(40) }],
    ['trust surface touched', { trustSurfaceTouched: true }],
    ['release commit', { isReleaseCommit: true }],
    ['checkpoint due', { checkpointDue: true }],
    ['FULL profile', { profile: 'FULL' as const }],
    ['unverified intermediate commits', { unverifiedIntermediateCommits: 1 }],
    ['missing PR', { associatedPr: null }],
    [
      'external PR',
      {
        associatedPr: {
          number: 305,
          state: 'MERGED',
          baseRefName: 'main',
          headSha: PR_HEAD,
          mergeCommitSha: HEAD,
          isCrossRepository: true,
        },
      },
    ],
  ])('rejects reuse on %s', (_label, overrides) => {
    expect(evaluateMainReuse(baseReuseInput(overrides)).ok).toBe(false);
  });

  it('triggers FULL on 5th STANDARD since last genuine FULL success, ignoring FAST and failed FULL', () => {
    const history: MainCommitHistoryEntry[] = [
      { sha: 's5', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 's4', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 'f2', profile: 'FAST', fullCiSuccess: false },
      { sha: 's3', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 'failed-full', profile: 'FULL', fullCiSuccess: false },
      { sha: 's2', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 'f1', profile: 'FAST', fullCiSuccess: false },
      { sha: 's1', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 's0', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 'full-ok', profile: 'FULL', fullCiSuccess: true },
    ];
    const cp = evaluateCheckpointCount(history);
    expect(cp.checkpointDue).toBe(true);
    expect(cp.standardCount).toBe(5);
    expect(cp.lastFullSha).toBe('full-ok');

    // Once the latest commit succeeds FULL, count resets and next commit is not due
    const afterFull: MainCommitHistoryEntry[] = [
      { sha: 's6', profile: 'STANDARD', fullCiSuccess: false },
      { sha: 's5', profile: 'STANDARD', fullCiSuccess: true },
      ...history.slice(1),
    ];
    const cpAfter = evaluateCheckpointCount(afterFull);
    expect(cpAfter.checkpointDue).toBe(false);
    expect(cpAfter.standardCount).toBe(0);
    expect(cpAfter.lastFullSha).toBe('s5');
  });

  it('falls back conservatively to checkpointDue when no FULL success baseline exists', () => {
    const cp = evaluateCheckpointCount([
      { sha: 'c1', profile: 'FAST', fullCiSuccess: false },
      { sha: 'c2', profile: 'FAST', fullCiSuccess: false },
    ]);
    expect(cp.checkpointDue).toBe(true);
    expect(cp.lastFullSha).toBeNull();
  });
});
