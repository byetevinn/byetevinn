import type { GateReuseEvidence } from './ci-gate.ts';
import type { CiProfile } from './ci-plan.ts';

export const CHECKPOINT_STANDARD_LIMIT = 5;

export interface MainCommitHistoryEntry {
  sha: string;
  profile: CiProfile | 'UNKNOWN';
  fullCiSuccess: boolean;
}

export interface CheckpointDecision {
  checkpointDue: boolean;
  standardCount: number;
  lastFullSha: string | null;
  reason: string;
}

/**
 * Counts verified `STANDARD` merges along `first-parent` since the latest genuinely
 * `success` `FULL` CI run on `main` (R04).
 * Interleaved `FAST` commits neither count nor reset; failed/cancelled `FULL` runs do not reset.
 */
export function evaluateCheckpointCount(
  historyNewestFirst: readonly MainCommitHistoryEntry[],
): CheckpointDecision {
  const seen = new Set<string>();
  let standardCount = 0;
  let lastFullSha: string | null = null;

  for (let i = 0; i < historyNewestFirst.length; i++) {
    const entry = historyNewestFirst[i]!;
    if (seen.has(entry.sha)) continue;
    seen.add(entry.sha);

    if (entry.fullCiSuccess) {
      lastFullSha = entry.sha;
      break;
    }
    if (i > 0 && entry.profile === 'STANDARD') {
      standardCount++;
    }
  }

  if (!lastFullSha) {
    return {
      checkpointDue: true,
      standardCount,
      lastFullSha: null,
      reason: 'no-verified-full-baseline-in-history',
    };
  }
  if (standardCount >= CHECKPOINT_STANDARD_LIMIT) {
    return {
      checkpointDue: true,
      standardCount,
      lastFullSha,
      reason: `standard-merges-since-full (${standardCount}) reached limit (${CHECKPOINT_STANDARD_LIMIT})`,
    };
  }
  return {
    checkpointDue: false,
    standardCount,
    lastFullSha,
    reason: `standard-merges-since-full=${standardCount}/${CHECKPOINT_STANDARD_LIMIT}`,
  };
}

export interface MainReuseInput {
  eventName: string;
  headSha: string;
  mainTreeSha: string;
  mainPolicyRevision: string;
  profile: CiProfile;
  trustSurfaceTouched: boolean;
  isReleaseCommit: boolean;
  checkpointDue: boolean;
  unverifiedIntermediateCommits: number;
  associatedPr: {
    number: number;
    state: string;
    baseRefName: string;
    headSha: string;
    mergeCommitSha: string | null;
    isCrossRepository: boolean;
  } | null;
  prCiRun: {
    id: number;
    attempt: number;
    workflowPath: string;
    status: string;
    conclusion: string | null;
    headSha: string;
    testedTreeSha: string | null;
    policyRevision: string | null;
    profile: CiProfile;
    requiredChecksSucceeded: boolean;
  } | null;
}

/**
 * Verifies whether a `push` to `main` can safely reuse a proven `pull_request` CI run (R04).
 * Never reuses for trust-surface changes, releases, checkpoints, external PRs, mismatched trees,
 * stale policies, or unverified intermediate commits.
 */
export function evaluateMainReuse(input: MainReuseInput): GateReuseEvidence {
  const reject = (reason: string): GateReuseEvidence => ({
    ok: false,
    prNumber: input.associatedPr?.number ?? null,
    prRunId: input.prCiRun?.id ?? null,
    prRunAttempt: input.prCiRun?.attempt ?? null,
    reason,
  });

  if (input.eventName !== 'push') return reject('reuse applies only to push events');
  if (input.trustSurfaceTouched) return reject('trust-surface changes cannot reuse PR CI');
  if (input.isReleaseCommit) return reject('release commit requires FULL validation');
  if (input.checkpointDue) return reject('periodic FULL checkpoint is due');
  if (input.profile === 'FULL') return reject('FULL profile never reuses partial PR validation');
  if (input.unverifiedIntermediateCommits > 0) {
    return reject(`unverified intermediate commits (${input.unverifiedIntermediateCommits})`);
  }

  const pr = input.associatedPr;
  if (!pr) return reject('no merged PR associated with push commit');
  if (pr.state !== 'MERGED') return reject(`associated PR #${pr.number} state is ${pr.state}`);
  if (pr.baseRefName !== 'main') return reject(`PR #${pr.number} baseRef is ${pr.baseRefName}`);
  if (pr.isCrossRepository) return reject('external/fork PR cannot be reused on main');
  if (pr.mergeCommitSha !== input.headSha) {
    return reject(`PR mergeCommitSha (${pr.mergeCommitSha ?? 'none'}) != push headSha`);
  }

  const run = input.prCiRun;
  if (!run) return reject(`no CI run found for PR #${pr.number}`);
  if (run.workflowPath !== '.github/workflows/ci.yml') {
    return reject(`unexpected PR CI workflow: ${run.workflowPath}`);
  }
  if (run.status !== 'completed' || run.conclusion !== 'success') {
    return reject(
      `PR CI run ${run.id} did not succeed (${run.status}/${run.conclusion ?? 'none'})`,
    );
  }
  if (run.attempt < 1) return reject('invalid PR CI run attempt');
  if (run.headSha !== pr.headSha) return reject('PR CI run headSha mismatch');
  if (run.testedTreeSha !== input.mainTreeSha) {
    return reject(
      `tested tree mismatch (pr=${run.testedTreeSha ?? 'none'} != main=${input.mainTreeSha})`,
    );
  }
  if (run.policyRevision !== input.mainPolicyRevision) {
    return reject('PR policyRevision differs from current main policy');
  }
  if (run.profile !== input.profile) {
    return reject(`PR profile (${run.profile}) != main profile (${input.profile})`);
  }
  if (!run.requiredChecksSucceeded) {
    return reject('PR CI required checks did not all succeed');
  }

  return {
    ok: true,
    prNumber: pr.number,
    prRunId: run.id,
    prRunAttempt: run.attempt,
    reason: `verified-pr-${pr.number}-run-${run.id}-tree-match`,
  };
}
