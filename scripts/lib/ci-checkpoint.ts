import { execFileSync } from 'node:child_process';
import type { CiProfile } from './ci-plan.ts';

export const CHECKPOINT_STANDARD_LIMIT = 5;

export interface RunJobSnapshot {
  name: string;
  status: string;
  conclusion: string | null;
  stepsExecuted: readonly string[];
}

export interface MainWorkflowRunSnapshot {
  id: number;
  attempt: number;
  path: string;
  headSha: string;
  headBranch: string;
  event: string;
  status: string;
  conclusion: string | null;
  jobs: readonly RunJobSnapshot[];
}

export interface MainCommitHistoryEntry {
  sha: string;
  profile: CiProfile | 'UNKNOWN';
  fullCiSuccess: boolean;
  anyCiSuccess: boolean;
}

export interface CheckpointDecision {
  checkpointDue: boolean;
  standardCount: number;
  lastFullSha: string | null;
  lastVerifiedMainSha: string | null;
  reason: string;
}

const ALLOWED_MAIN_EVENTS = new Set(['push', 'workflow_dispatch', 'schedule']);

function hasSuccessStep(job: RunJobSnapshot | undefined, stepName: string): boolean {
  return (
    job?.status === 'completed' &&
    job.conclusion === 'success' &&
    job.stepsExecuted.includes(stepName)
  );
}

/**
 * Verifies a genuine FULL CI run on `main`: `.github/workflows/ci.yml`, `success`,
 * `gate` `success`, `Run pnpm check:full` on Node 22 & 24, and `Run pnpm test:e2e` (integral).
 * Never infers FULL from job names alone (STANDARD UI also runs all three jobs).
 */
export function isGenuineFullRun(run: MainWorkflowRunSnapshot): boolean {
  if (
    run.path !== '.github/workflows/ci.yml' ||
    run.headBranch !== 'main' ||
    !ALLOWED_MAIN_EVENTS.has(run.event) ||
    run.status !== 'completed' ||
    run.conclusion !== 'success' ||
    run.attempt < 1
  ) {
    return false;
  }
  const byName = new Map(run.jobs.map((j) => [j.name, j]));
  const gate = byName.get('gate');
  if (gate?.status !== 'completed' || gate.conclusion !== 'success') return false;
  return (
    hasSuccessStep(byName.get('check (node 22)'), 'Run pnpm check:full') &&
    hasSuccessStep(byName.get('check (node 24)'), 'Run pnpm check:full') &&
    hasSuccessStep(byName.get('e2e (dashboard smoke)'), 'Run pnpm test:e2e')
  );
}

/**
 * Derives historical run profile strictly from its real executed steps/gate (never retrospective graph).
 */
export function detectRunProfileFromRun(run: MainWorkflowRunSnapshot): {
  profile: CiProfile | 'UNKNOWN';
  fullCiSuccess: boolean;
  anyCiSuccess: boolean;
} {
  if (
    run.path !== '.github/workflows/ci.yml' ||
    run.headBranch !== 'main' ||
    !ALLOWED_MAIN_EVENTS.has(run.event) ||
    run.status !== 'completed' ||
    run.conclusion !== 'success'
  ) {
    return { profile: 'UNKNOWN', fullCiSuccess: false, anyCiSuccess: false };
  }
  const byName = new Map(run.jobs.map((j) => [j.name, j]));
  const gate = byName.get('gate');
  if (gate?.status !== 'completed' || gate.conclusion !== 'success') {
    return { profile: 'UNKNOWN', fullCiSuccess: false, anyCiSuccess: false };
  }
  if (isGenuineFullRun(run)) {
    return { profile: 'FULL', fullCiSuccess: true, anyCiSuccess: true };
  }
  if (
    hasSuccessStep(byName.get('check (node 24)'), 'Run pnpm check:affected') &&
    hasSuccessStep(byName.get('check (node 22)'), 'Run pnpm test:affected')
  ) {
    return { profile: 'STANDARD', fullCiSuccess: false, anyCiSuccess: true };
  }
  if (hasSuccessStep(byName.get('check (node 24)'), 'Run pnpm check:changed')) {
    return { profile: 'FAST', fullCiSuccess: false, anyCiSuccess: true };
  }
  return { profile: 'UNKNOWN', fullCiSuccess: false, anyCiSuccess: false };
}

/**
 * Counts distinct `first-parent` `STANDARD` integrations since the last genuine `FULL` `success` on `main` (A03/A04).
 * Includes index 0 (current commit) when `STANDARD`; `FAST` neither counts nor resets; failed `FULL` does not reset.
 */
export function evaluateCheckpointCount(
  historyNewestFirst: readonly MainCommitHistoryEntry[],
): CheckpointDecision {
  const seen = new Set<string>();
  let standardCount = 0;
  let lastFullSha: string | null = null;
  let lastVerifiedMainSha: string | null = null;
  let hasUnknownIntermediate = false;

  for (let i = 0; i < historyNewestFirst.length; i++) {
    const entry = historyNewestFirst[i]!;
    if (seen.has(entry.sha)) continue;
    seen.add(entry.sha);

    if (i > 0 && !lastVerifiedMainSha && entry.anyCiSuccess) {
      lastVerifiedMainSha = entry.sha;
    }
    if (entry.fullCiSuccess) {
      lastFullSha = entry.sha;
      break;
    }
    if (i > 0 && entry.profile === 'UNKNOWN') {
      hasUnknownIntermediate = true;
    }
    if (entry.profile === 'STANDARD') {
      standardCount++;
    }
  }

  if (hasUnknownIntermediate) {
    return {
      checkpointDue: true,
      standardCount,
      lastFullSha,
      lastVerifiedMainSha,
      reason: 'unknown-intermediate-commit-forces-full',
    };
  }
  if (!lastFullSha) {
    return {
      checkpointDue: true,
      standardCount,
      lastFullSha: null,
      lastVerifiedMainSha,
      reason: 'no-verified-full-baseline-in-history',
    };
  }
  if (standardCount >= CHECKPOINT_STANDARD_LIMIT) {
    return {
      checkpointDue: true,
      standardCount,
      lastFullSha,
      lastVerifiedMainSha,
      reason: `standard-merges-since-full (${standardCount}) reached limit (${CHECKPOINT_STANDARD_LIMIT})`,
    };
  }
  return {
    checkpointDue: false,
    standardCount,
    lastFullSha,
    lastVerifiedMainSha,
    reason: `standard-merges-since-full=${standardCount}/${CHECKPOINT_STANDARD_LIMIT}`,
  };
}

function ghJson<T>(endpoint: string): T | null {
  if (!process.env['GH_TOKEN']) return null;
  try {
    const out = execFileSync('gh', ['api', endpoint], {
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(out) as T;
  } catch {
    return null;
  }
}

export function resolveMainCheckpointViaApi(
  repo: string,
  root: string,
  headSha: string,
  currentProfile: CiProfile,
): CheckpointDecision {
  const firstParentRaw = execFileSync(
    'git',
    ['rev-list', '--first-parent', '--max-count=15', headSha],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
  ).trim();
  const shas = firstParentRaw ? firstParentRaw.split(/\s+/).filter(Boolean) : [headSha];

  const runsResp = ghJson<{
    workflow_runs: Array<{
      id: number;
      run_attempt: number;
      path: string;
      head_sha: string;
      head_branch: string;
      event: string;
      status: string;
      conclusion: string | null;
    }>;
  }>(`repos/${repo}/actions/runs?branch=main&per_page=25`);

  const bySha = new Map<
    string,
    { profile: CiProfile | 'UNKNOWN'; fullCiSuccess: boolean; anyCiSuccess: boolean }
  >();
  for (const r of runsResp?.workflow_runs ?? []) {
    if (
      r.path !== '.github/workflows/ci.yml' ||
      r.status !== 'completed' ||
      r.conclusion !== 'success'
    ) {
      continue;
    }
    if (bySha.get(r.head_sha)?.fullCiSuccess) continue;
    const jobsResp = ghJson<{
      jobs: Array<{
        name: string;
        status: string;
        conclusion: string | null;
        steps?: Array<{ name: string; conclusion: string | null }>;
      }>;
    }>(`repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=20`);
    const snapshot: MainWorkflowRunSnapshot = {
      id: r.id,
      attempt: r.run_attempt || 1,
      path: r.path,
      headSha: r.head_sha,
      headBranch: r.head_branch,
      event: r.event,
      status: r.status,
      conclusion: r.conclusion,
      jobs: (jobsResp?.jobs ?? []).map((j) => ({
        name: j.name,
        status: j.status,
        conclusion: j.conclusion,
        stepsExecuted: (j.steps ?? []).filter((s) => s.conclusion === 'success').map((s) => s.name),
      })),
    };
    const detected = detectRunProfileFromRun(snapshot);
    const prev = bySha.get(r.head_sha);
    if (!prev || detected.fullCiSuccess) bySha.set(r.head_sha, detected);
  }

  const history: MainCommitHistoryEntry[] = shas.map((sha, idx) => {
    const info = bySha.get(sha);
    return {
      sha,
      profile: idx === 0 ? currentProfile : (info?.profile ?? 'UNKNOWN'),
      fullCiSuccess: info?.fullCiSuccess ?? false,
      anyCiSuccess: info?.anyCiSuccess ?? false,
    };
  });

  return evaluateCheckpointCount(history);
}
