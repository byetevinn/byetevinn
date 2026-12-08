import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import {
  classifyChanges,
  type ClassificationPlan,
  type LegacyCiMode,
} from '../lib/ci-classifier.ts';
import { CHECKPOINT_STANDARD_LIMIT, resolveMainCheckpointViaApi } from '../lib/ci-checkpoint.ts';
import { listGitChangedPaths, type GitDiffMode } from '../lib/ci-git-diff.ts';
import type { CiEventName } from '../lib/ci-plan.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

export type CiMode = LegacyCiMode;
export type { ClassificationPlan };
export { CHECKPOINT_STANDARD_LIMIT };

export function shouldPromoteCheckpoint(standardCountSinceFull: number): boolean {
  return standardCountSinceFull >= CHECKPOINT_STANDARD_LIMIT;
}

export function classifyPaths(paths: readonly string[] | null): CiMode {
  return classifyChanges(paths, buildWorkspaceGraph('.')).legacyMode;
}

export function listChangedPaths(
  base: string | undefined,
  head: string | undefined,
): string[] | null {
  return listGitChangedPaths('range', { base, head });
}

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

export function classifyRepository(options: {
  mode?: GitDiffMode;
  base?: string | undefined;
  head?: string | undefined;
  testedSha?: string | undefined;
  root?: string | undefined;
  repository?: string | undefined;
  eventName?: CiEventName | undefined;
}): ClassificationPlan {
  const mode = options.mode ?? 'range';
  const root = options.root ?? '.';
  const eventName = (options.eventName ??
    process.env['EVENT_NAME'] ??
    process.env['GITHUB_EVENT_NAME'] ??
    'pull_request') as CiEventName;
  const repository =
    options.repository ?? process.env['GITHUB_REPOSITORY'] ?? 'byetevinn/byetevinn';
  const testedSha = options.testedSha ?? process.env['CI_TESTED_SHA'] ?? options.head;
  const diffTarget = eventName === 'pull_request' && testedSha ? testedSha : options.head;
  const changed = listGitChangedPaths(mode, { base: options.base, head: diffTarget, cwd: root });
  const graph = buildWorkspaceGraph(root);
  const testedTreeSha = testedSha
    ? gitOut(['rev-parse', `${testedSha}^{tree}`], root)
    : gitOut(['rev-parse', 'HEAD^{tree}'], root);
  const prNumRaw = Number(process.env['CI_PR_NUMBER'] ?? '');
  const policyRevision =
    process.env['CI_POLICY_REVISION'] ?? options.base ?? gitOut(['rev-parse', 'HEAD'], root);

  return classifyChanges(changed, graph, {
    baseSha: options.base ?? null,
    headSha: options.head ?? null,
    testedSha: testedSha ?? options.head ?? null,
    testedTreeSha,
    policyRevision: policyRevision ?? null,
    prNumber: Number.isInteger(prNumRaw) && prNumRaw > 0 ? prNumRaw : null,
    baseRef: process.env['CI_BASE_REF'] ?? null,
    repository,
    eventName,
  });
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
  const root = args.root ?? '.';
  let plan = classifyRepository(args);
  let noChangeSkip = false;

  if (plan.eventName === 'push' && plan.headSha) {
    const pushHeadSha = plan.headSha;
    const cp = resolveMainCheckpointViaApi(plan.repository, root, pushHeadSha, plan.profile);
    if (!cp.lastVerifiedMainSha && plan.profile !== 'FULL') {
      plan = classifyChanges(null, buildWorkspaceGraph(root), {
        baseSha: plan.baseSha,
        headSha: plan.headSha,
        testedSha: plan.testedSha,
        testedTreeSha: plan.testedTreeSha,
        policyRevision: plan.policyRevision,
        baseRef: plan.baseRef,
        repository: plan.repository,
        eventName: 'push',
      });
    } else if (
      cp.lastVerifiedMainSha &&
      cp.lastVerifiedMainSha !== plan.baseSha &&
      plan.profile !== 'FULL'
    ) {
      // Cumulative diff since last genuinely approved main CI run (handles prior cancelled/failed main CI).
      plan = classifyRepository({
        ...args,
        base: cp.lastVerifiedMainSha,
        head: pushHeadSha,
        eventName: 'push',
      });
    }
    const postCp = resolveMainCheckpointViaApi(plan.repository, root, pushHeadSha, plan.profile);
    if (postCp.checkpointDue && plan.profile !== 'FULL') {
      plan = classifyChanges(null, buildWorkspaceGraph(root), {
        baseSha: plan.baseSha,
        headSha: plan.headSha,
        testedSha: plan.testedSha,
        testedTreeSha: plan.testedTreeSha,
        policyRevision: plan.policyRevision,
        baseRef: plan.baseRef,
        repository: plan.repository,
        eventName: 'push',
      });
    }
  } else if (plan.eventName === 'workflow_dispatch' || plan.eventName === 'schedule') {
    const headSha = plan.headSha ?? gitOut(['rev-parse', 'HEAD'], root) ?? '';
    const baseSha =
      plan.baseSha && !/^0{40}$/.test(plan.baseSha)
        ? plan.baseSha
        : (gitOut(['rev-parse', `${headSha}^`], root) ?? headSha);
    const cp = headSha ? resolveMainCheckpointViaApi(plan.repository, root, headSha, 'FULL') : null;
    if (plan.eventName === 'schedule' && cp?.lastFullSha === headSha) {
      noChangeSkip = true;
    }
    plan = classifyChanges(null, buildWorkspaceGraph(root), {
      baseSha,
      headSha,
      testedSha: headSha,
      testedTreeSha: plan.testedTreeSha,
      policyRevision: plan.policyRevision ?? headSha,
      baseRef: 'main',
      repository: plan.repository,
      eventName: plan.eventName,
    });
  }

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
      `base_sha=${plan.baseSha ?? ''}`,
      `tested_sha=${plan.testedSha ?? ''}`,
      `tested_tree_sha=${plan.testedTreeSha ?? ''}`,
      `policy_revision=${plan.policyRevision ?? ''}`,
      `no_change_skip=${String(noChangeSkip)}`,
      `plan_digest=${plan.planDigest}`,
      `plan=${JSON.stringify(plan)}`,
    ];
    appendFileSync(ghOut, `${lines.join('\n')}\n`, 'utf8');
  }
  console.log(JSON.stringify(plan));
}
