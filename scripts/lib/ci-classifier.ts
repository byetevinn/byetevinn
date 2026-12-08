import {
  computePlanDigest,
  type ClassificationPlan,
  type CiProfile,
  type LegacyCiMode,
} from './ci-plan.ts';
import { computeAffectedWorkspaces, type WorkspaceGraph } from './workspace-graph.ts';

export type { ClassificationPlan, CiProfile, LegacyCiMode };

const GOVERNANCE_ALLOWLIST: readonly RegExp[] = [
  /^docs\/roadmap\.md$/,
  /^docs\/governance\/(?:roadmap-config\.json|roadmap-burnup\.svg|roadmap-burndown\.svg|roadmap-v2\.md)$/,
  /^scripts\/roadmap\/[^/]+\.ts$/,
  /^scripts\/tests\/roadmap-v2\.test\.ts$/,
];

const PURE_DOCS_ALLOWLIST: readonly RegExp[] = [
  /^docs\/.+\.md$/,
  /^(?:README|README\.pt-BR|CHANGELOG|AGENTS|CONTRIBUTING|SECURITY)\.md$/,
  /^analytics\/README(?:\.pt-BR)?\.md$/,
  /^\.github\/(?:ISSUE_TEMPLATE\/.+|pull_request_template\.md)$/,
  /^LICENSE$/,
];

const TRUST_SURFACE_PATTERNS: readonly RegExp[] = [
  /^\.github\/workflows\//,
  /^\.husky\//,
  /^scripts\/checks\/(?:classify-ci|ci-gate|check|pre-commit)\.ts$/,
  /^scripts\/lib\/(?:ci-classifier|ci-gate|ci-git-diff|ci-plan|workspace-graph|local-evidence)\.ts$/,
  /^docs\/quality\/(?:ci-cd-policy|devops-01-plan)\.md$/,
];

const CRITICAL_FULL_PATTERNS: readonly RegExp[] = [
  ...TRUST_SURFACE_PATTERNS,
  /^ops\//,
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json|tsconfig.*\.json|eslint\.config\..*|vitest\.config\..*|\.prettierrc.*|\.prettierignore|\.jscpd\.json|\.nvmrc|\.editorconfig)$/,
  /^scripts\/(?:checks|lib|ops|publish|bench)\//,
  /^scripts\/tests\/(?!roadmap-v2\.test\.ts$).+\.test\.ts$/,
  /^packages\/(?:contracts|privacy|storage)\//,
  /^apps\/collector\/src\/publication\//,
];

const SCRIPT_WORKSPACE_MAP: ReadonlyArray<[string, readonly string[]]> = [
  ['scripts/render/', ['@byetevinn/svg-renderer']],
  ['scripts/diagnostics/', ['@byetevinn/collector', '@byetevinn/dashboard']],
];

const STANDARD_PREFIXES: readonly string[] = [
  'apps/dashboard/',
  'apps/collector/',
  'packages/design/',
  'packages/i18n/',
  'packages/github-client/',
  'packages/metrics/',
  'packages/svg-renderer/',
  ...SCRIPT_WORKSPACE_MAP.map(([p]) => p),
];

export interface ClassifyMeta {
  baseSha?: string | null;
  headSha?: string | null;
  repository?: string;
  eventName?: string;
}

function finalizePlan(raw: Omit<ClassificationPlan, 'planDigest'>): ClassificationPlan {
  return { ...raw, planDigest: computePlanDigest(raw) };
}

function fullPlan(
  reason: string,
  changedPaths: string[],
  graph: WorkspaceGraph | null,
  meta: ClassifyMeta = {},
  trustSurfaceTouched = false,
): ClassificationPlan {
  const allWorkspaces = graph ? [...graph.keys()].sort() : [];
  const computed = graph ? computeAffectedWorkspaces(graph, changedPaths) : null;
  return finalizePlan({
    schemaVersion: '1.0.0',
    repository: meta.repository ?? 'byetevinn/byetevinn',
    eventName: meta.eventName ?? 'pull_request',
    profile: 'FULL',
    legacyMode: 'full',
    reason,
    baseSha: meta.baseSha ?? null,
    headSha: meta.headSha ?? null,
    changedPaths,
    affectedWorkspaces: computed?.affected.length ? computed.affected : allWorkspaces,
    buildOrderWorkspaces: computed?.buildOrder.length ? computed.buildOrder : allWorkspaces,
    nodeMatrix: [22, 24],
    runDocsChecks: true,
    runRoadmapChecks: true,
    runAffectedChecks: true,
    runFullSuite: true,
    runNode22: true,
    runE2e: true,
    e2eSuite: 'full',
    trustSurfaceTouched,
  });
}

/**
 * Central FAST/STANDARD/FULL classifier (DEV-03 / DEV-04).
 * Always falls back to FULL on empty/null diffs, missing workspace graph, critical paths, or unknown paths.
 */
export function classifyChanges(
  rawPaths: readonly string[] | null,
  graph: WorkspaceGraph | null,
  meta: ClassifyMeta = {},
): ClassificationPlan {
  if (!rawPaths || rawPaths.length === 0) {
    return fullPlan('empty-or-unavailable-diff', [], graph, meta);
  }
  if (!graph || graph.size === 0) {
    return fullPlan('unavailable-workspace-graph', [...rawPaths], null, meta);
  }

  const changedPaths = rawPaths.map((p) => p.replace(/\\/g, '/'));
  if (changedPaths.some((p) => p.trim().length === 0 || /[\r\n\0]/.test(p))) {
    return fullPlan('invalid-path-entry', changedPaths, graph, meta);
  }

  const trustTouched = changedPaths.some((p) => TRUST_SURFACE_PATTERNS.some((re) => re.test(p)));
  let hasStandard = false;
  let hasRoadmap = false;
  let hasDocs = false;

  for (const p of changedPaths) {
    if (CRITICAL_FULL_PATTERNS.some((re) => re.test(p))) {
      return fullPlan(`critical-path:${p}`, changedPaths, graph, meta, trustTouched);
    }
    if (GOVERNANCE_ALLOWLIST.some((re) => re.test(p))) {
      hasRoadmap = true;
      continue;
    }
    if (PURE_DOCS_ALLOWLIST.some((re) => re.test(p))) {
      hasDocs = true;
      continue;
    }
    if (STANDARD_PREFIXES.some((prefix) => p.startsWith(prefix))) {
      hasStandard = true;
      continue;
    }
    return fullPlan(`unknown-path:${p}`, changedPaths, graph, meta, trustTouched);
  }

  if (!hasStandard) {
    const governanceOnly = changedPaths.every((p) => GOVERNANCE_ALLOWLIST.some((re) => re.test(p)));
    return finalizePlan({
      schemaVersion: '1.0.0',
      repository: meta.repository ?? 'byetevinn/byetevinn',
      eventName: meta.eventName ?? 'pull_request',
      profile: 'FAST',
      legacyMode: governanceOnly ? 'governance' : 'full',
      reason: governanceOnly ? 'governance-only' : 'docs-only',
      baseSha: meta.baseSha ?? null,
      headSha: meta.headSha ?? null,
      changedPaths,
      affectedWorkspaces: [],
      buildOrderWorkspaces: [],
      nodeMatrix: [24],
      runDocsChecks: hasDocs || hasRoadmap,
      runRoadmapChecks: hasRoadmap,
      runAffectedChecks: false,
      runFullSuite: false,
      runNode22: false,
      runE2e: false,
      e2eSuite: 'none',
      trustSurfaceTouched: false,
    });
  }

  const extraWorkspaces: string[] = [];
  for (const p of changedPaths) {
    for (const [prefix, mapped] of SCRIPT_WORKSPACE_MAP) {
      if (p.startsWith(prefix)) extraWorkspaces.push(...mapped);
    }
  }
  const { affected, buildOrder } = computeAffectedWorkspaces(graph, changedPaths, extraWorkspaces);
  if (affected.length === 0) {
    return fullPlan('standard-without-affected-workspace', changedPaths, graph, meta, trustTouched);
  }
  const uiAffected =
    affected.includes('@byetevinn/dashboard') ||
    changedPaths.some((p) => p.startsWith('apps/dashboard/'));

  return finalizePlan({
    schemaVersion: '1.0.0',
    repository: meta.repository ?? 'byetevinn/byetevinn',
    eventName: meta.eventName ?? 'pull_request',
    profile: 'STANDARD',
    legacyMode: 'full',
    reason: uiAffected ? 'standard-ui-affected' : 'standard-non-ui-affected',
    baseSha: meta.baseSha ?? null,
    headSha: meta.headSha ?? null,
    changedPaths,
    affectedWorkspaces: affected,
    buildOrderWorkspaces: buildOrder,
    nodeMatrix: [22, 24],
    runDocsChecks: hasDocs || hasRoadmap,
    runRoadmapChecks: hasRoadmap,
    runAffectedChecks: true,
    runFullSuite: false,
    runNode22: true,
    runE2e: uiAffected,
    e2eSuite: uiAffected ? 'smoke' : 'none',
    trustSurfaceTouched: false,
  });
}
