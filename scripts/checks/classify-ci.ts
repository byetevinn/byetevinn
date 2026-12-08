import { appendFileSync } from 'node:fs';
import {
  classifyChanges,
  type ClassificationPlan,
  type LegacyCiMode,
} from '../lib/ci-classifier.ts';
import { listGitChangedPaths, type GitDiffMode } from '../lib/ci-git-diff.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

export type CiMode = LegacyCiMode;
export type { ClassificationPlan };

/** Backward-compatible helper used by tests and legacy callers. */
export function classifyPaths(paths: readonly string[] | null): CiMode {
  return classifyChanges(paths, buildWorkspaceGraph('.')).legacyMode;
}

/** Backward-compatible range diff helper (preserves rename old+new and FULL fallback). */
export function listChangedPaths(
  base: string | undefined,
  head: string | undefined,
): string[] | null {
  return listGitChangedPaths('range', { base, head });
}

export const CHECKPOINT_STANDARD_LIMIT = 5;

export function shouldPromoteCheckpoint(standardCountSinceFull: number): boolean {
  return standardCountSinceFull >= CHECKPOINT_STANDARD_LIMIT;
}

function countStandardSinceFull(root: string, headRef: string): number {
  const graph = buildWorkspaceGraph(root);
  if (!graph) return CHECKPOINT_STANDARD_LIMIT;
  let count = 0;
  for (let i = 0; i < CHECKPOINT_STANDARD_LIMIT; i++) {
    const cur = `${headRef}~${i}`;
    const prev = `${headRef}~${i + 1}`;
    const paths = listGitChangedPaths('range', { base: prev, head: cur, cwd: root });
    const plan = classifyChanges(paths, graph, { baseSha: prev, headSha: cur });
    if (plan.profile === 'FULL') break;
    if (plan.profile === 'STANDARD') count++;
  }
  return count;
}

export function classifyRepository(options: {
  mode?: GitDiffMode;
  base?: string | undefined;
  head?: string | undefined;
  root?: string | undefined;
  repository?: string | undefined;
  eventName?: string | undefined;
}): ClassificationPlan {
  const mode = options.mode ?? 'range';
  const root = options.root ?? '.';
  const eventName = options.eventName ?? process.env['GITHUB_EVENT_NAME'] ?? 'pull_request';
  const repository =
    options.repository ?? process.env['GITHUB_REPOSITORY'] ?? 'byetevinn/byetevinn';
  const changed = listGitChangedPaths(mode, {
    base: options.base,
    head: options.head,
    cwd: root,
  });
  const graph = buildWorkspaceGraph(root);
  const plan = classifyChanges(changed, graph, {
    baseSha: options.base ?? null,
    headSha: options.head ?? null,
    repository,
    eventName,
  });
  if (
    eventName === 'push' &&
    plan.profile === 'STANDARD' &&
    options.head &&
    shouldPromoteCheckpoint(countStandardSinceFull(root, options.head))
  ) {
    return classifyChanges(null, graph, {
      baseSha: options.base ?? null,
      headSha: options.head ?? null,
      repository,
      eventName,
    });
  }
  return plan;
}

function parseArgs(argv: readonly string[]): {
  mode: GitDiffMode;
  base?: string | undefined;
  head?: string | undefined;
  root?: string | undefined;
} {
  let mode: GitDiffMode = 'range';
  let base = process.env['CI_BASE_SHA'];
  let head = process.env['CI_HEAD_SHA'];
  let root: string | undefined;
  for (const arg of argv) {
    if (arg.startsWith('--mode=')) {
      const val = arg.slice('--mode='.length);
      if (val === 'staged' || val === 'working' || val === 'range' || val === 'local-union') {
        mode = val;
      }
    } else if (arg.startsWith('--base=')) base = arg.slice('--base='.length);
    else if (arg.startsWith('--head=')) head = arg.slice('--head='.length);
    else if (arg.startsWith('--root=')) root = arg.slice('--root='.length);
  }
  return { mode, base, head, root };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = parseArgs(process.argv.slice(2));
  const plan = classifyRepository(args);
  const ghOut = process.env['GITHUB_OUTPUT'];
  if (ghOut) {
    const lines = [
      `mode=${plan.legacyMode}`,
      `profile=${plan.profile}`,
      `run_e2e=${String(plan.runE2e)}`,
      `e2e_suite=${plan.e2eSuite}`,
      `run_node22=${String(plan.runNode22)}`,
      `node_matrix=${JSON.stringify(plan.nodeMatrix)}`,
      `affected=${plan.affectedWorkspaces.join(',')}`,
      `plan_digest=${plan.planDigest}`,
      `plan=${JSON.stringify(plan)}`,
    ];
    appendFileSync(ghOut, `${lines.join('\n')}\n`, 'utf8');
  }
  console.log(JSON.stringify(plan));
}
