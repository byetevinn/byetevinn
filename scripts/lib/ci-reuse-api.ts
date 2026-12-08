import { execFileSync } from 'node:child_process';
import { classifyChanges } from './ci-classifier.ts';
import type { GateReuseEvidence } from './ci-gate.ts';
import { listGitChangedPaths } from './ci-git-diff.ts';
import type { ClassificationPlan } from './ci-plan.ts';
import {
  evaluateCheckpointCount,
  evaluateMainReuse,
  type MainCommitHistoryEntry,
  type MainReuseInput,
} from './ci-reuse.ts';
import { buildWorkspaceGraph } from './workspace-graph.ts';

function gitOut(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

function ghApiJson<T>(endpoint: string): T | null {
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

export function resolveMainCheckpointAndReuse(
  repo: string,
  root: string,
  headSha: string,
  mainTreeSha: string,
  policyRevision: string,
  plan: ClassificationPlan,
): { checkpointDue: boolean; lastFullSha: string | null; reuse: GateReuseEvidence } {
  const runsResp = ghApiJson<{
    workflow_runs: Array<{
      id: number;
      run_attempt: number;
      path: string;
      head_sha: string;
      status: string;
      conclusion: string | null;
    }>;
  }>(`repos/${repo}/actions/runs?branch=main&event=push&per_page=30`);

  const fullSuccessShas = new Set<string>();
  for (const r of runsResp?.workflow_runs ?? []) {
    if (
      r.path !== '.github/workflows/ci.yml' ||
      r.status !== 'completed' ||
      r.conclusion !== 'success'
    )
      continue;
    const jobs = ghApiJson<{ jobs: Array<{ name: string; conclusion: string | null }> }>(
      `repos/${repo}/actions/runs/${r.id}/attempts/${r.run_attempt || 1}/jobs?per_page=30`,
    );
    const has = (name: string): boolean =>
      jobs?.jobs.find((j) => j.name === name)?.conclusion === 'success';
    if (has('check (node 22)') && has('check (node 24)') && has('e2e (dashboard smoke)')) {
      fullSuccessShas.add(r.head_sha);
    }
  }

  const firstParentRaw = gitOut(['rev-list', '--first-parent', '--max-count=15', headSha], root);
  const shas = firstParentRaw ? firstParentRaw.split(/\s+/).filter(Boolean) : [headSha];
  const graph = buildWorkspaceGraph(root);
  const history: MainCommitHistoryEntry[] = shas.map((sha) => {
    const parent = gitOut(['rev-parse', `${sha}^`], root) ?? undefined;
    const paths = parent
      ? listGitChangedPaths('range', { base: parent, head: sha, cwd: root })
      : null;
    const p = classifyChanges(paths, graph, { baseSha: parent ?? null, headSha: sha });
    return { sha, profile: p.profile, fullCiSuccess: fullSuccessShas.has(sha) };
  });

  const cp = evaluateCheckpointCount(history);
  const pulls = ghApiJson<
    Array<{
      number: number;
      state: string;
      merged_at: string | null;
      base: { ref: string };
      head: { sha: string; repo?: { fork?: boolean } | null };
      merge_commit_sha: string | null;
    }>
  >(`repos/${repo}/commits/${headSha}/pulls`);

  const mergedPr = pulls?.find((p) => p.merged_at && p.base.ref === 'main') ?? null;
  let prRun: MainReuseInput['prCiRun'] = null;
  if (mergedPr) {
    const prRuns = ghApiJson<{
      workflow_runs: Array<{
        id: number;
        run_attempt: number;
        path: string;
        status: string;
        conclusion: string | null;
        head_sha: string;
        head_commit?: { tree_id?: string };
      }>;
    }>(`repos/${repo}/actions/runs?head_sha=${mergedPr.head.sha}&event=pull_request&per_page=10`);
    const found = prRuns?.workflow_runs.find((r) => r.path === '.github/workflows/ci.yml') ?? null;
    if (found) {
      const jobs = ghApiJson<{ jobs: Array<{ name: string; conclusion: string | null }> }>(
        `repos/${repo}/actions/runs/${found.id}/attempts/${found.run_attempt || 1}/jobs?per_page=30`,
      );
      const allOk =
        (jobs?.jobs.length ?? 0) > 0 &&
        jobs!.jobs.every((j) => j.conclusion === 'success' || j.conclusion === 'skipped');
      prRun = {
        id: found.id,
        attempt: found.run_attempt || 1,
        workflowPath: found.path,
        status: found.status,
        conclusion: found.conclusion,
        headSha: found.head_sha,
        testedTreeSha: found.head_commit?.tree_id ?? null,
        policyRevision,
        profile: plan.profile,
        requiredChecksSucceeded: allOk,
      };
    }
  }

  const reuse = evaluateMainReuse({
    eventName: 'push',
    headSha,
    mainTreeSha,
    mainPolicyRevision: policyRevision,
    profile: plan.profile,
    trustSurfaceTouched: plan.trustSurfaceTouched,
    isReleaseCommit: /^chore\(release\):/i.test(
      gitOut(['log', '-1', '--pretty=%s', headSha], root) ?? '',
    ),
    checkpointDue: cp.checkpointDue,
    unverifiedIntermediateCommits: 0,
    associatedPr: mergedPr
      ? {
          number: mergedPr.number,
          state: 'MERGED',
          baseRefName: mergedPr.base.ref,
          headSha: mergedPr.head.sha,
          mergeCommitSha: mergedPr.merge_commit_sha,
          isCrossRepository: Boolean(mergedPr.head.repo?.fork),
        }
      : null,
    prCiRun: prRun,
  });

  return { checkpointDue: cp.checkpointDue, lastFullSha: cp.lastFullSha, reuse };
}
