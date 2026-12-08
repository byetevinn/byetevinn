import { computeAffectedWorkspaces, type WorkspaceGraph } from './workspace-graph.ts';

export type CiProfile = 'FAST' | 'STANDARD' | 'FULL';
export type LegacyCiMode = 'governance' | 'full';

export interface ClassificationPlan {
  profile: CiProfile;
  legacyMode: LegacyCiMode;
  reason: string;
  baseSha: string | null;
  headSha: string | null;
  changedPaths: string[];
  affectedWorkspaces: string[];
  buildOrderWorkspaces: string[];
  runDocsChecks: boolean;
  runRoadmapChecks: boolean;
  runAffectedChecks: boolean;
  runFullSuite: boolean;
  runNode22: boolean;
  runE2e: boolean;
  e2eSuite: 'none' | 'smoke' | 'full';
}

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

const CRITICAL_FULL_PATTERNS: readonly RegExp[] = [
  /^\.github\/workflows\//,
  /^\.husky\//,
  /^ops\//,
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|package\.json|tsconfig.*\.json|eslint\.config\..*|vitest\.config\..*|\.prettierrc.*|\.prettierignore|\.jscpd\.json|\.nvmrc|\.editorconfig)$/,
  /^scripts\/(?:checks|lib|ops|publish|bench)\//,
  /^scripts\/tests\/(?!roadmap-v2\.test\.ts$).+\.test\.ts$/,
  /^packages\/(?:contracts|privacy|storage)\//,
  /^apps\/collector\/src\/publication\//,
];

const STANDARD_PREFIXES: readonly string[] = [
  'apps/dashboard/',
  'apps/collector/',
  'packages/design/',
  'packages/i18n/',
  'packages/github-client/',
  'packages/metrics/',
  'packages/svg-renderer/',
  'scripts/render/',
  'scripts/diagnostics/',
];

function fullPlan(
  reason: string,
  changedPaths: string[],
  graph: WorkspaceGraph | null,
  meta: { baseSha?: string | null; headSha?: string | null } = {},
): ClassificationPlan {
  const allWorkspaces = graph ? [...graph.keys()].sort() : [];
  const computed = graph ? computeAffectedWorkspaces(graph, changedPaths) : null;
  return {
    profile: 'FULL',
    legacyMode: 'full',
    reason,
    baseSha: meta.baseSha ?? null,
    headSha: meta.headSha ?? null,
    changedPaths,
    affectedWorkspaces: computed?.affected.length ? computed.affected : allWorkspaces,
    buildOrderWorkspaces: computed?.buildOrder.length ? computed.buildOrder : allWorkspaces,
    runDocsChecks: true,
    runRoadmapChecks: true,
    runAffectedChecks: true,
    runFullSuite: true,
    runNode22: true,
    runE2e: true,
    e2eSuite: 'full',
  };
}

/**
 * Central FAST/STANDARD/FULL classifier (DEV-03 / DEV-04).
 * Always falls back to FULL on empty/null diffs, missing workspace graph, critical paths, or unknown paths.
 */
export function classifyChanges(
  rawPaths: readonly string[] | null,
  graph: WorkspaceGraph | null,
  meta: { baseSha?: string | null; headSha?: string | null } = {},
): ClassificationPlan {
  if (!rawPaths || rawPaths.length === 0) {
    return fullPlan('empty-or-unavailable-diff', [], graph, meta);
  }
  if (!graph || graph.size === 0) {
    return fullPlan('unavailable-workspace-graph', [...rawPaths], null, meta);
  }

  const changedPaths = rawPaths.map((p) => p.trim().replace(/\\/g, '/'));
  if (changedPaths.some((p) => p.length === 0)) {
    return fullPlan('blank-path-entry', changedPaths, graph, meta);
  }

  let hasStandard = false;
  let hasRoadmap = false;
  let hasDocs = false;

  for (const p of changedPaths) {
    if (CRITICAL_FULL_PATTERNS.some((re) => re.test(p))) {
      return fullPlan(`critical-path:${p}`, changedPaths, graph, meta);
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
    return fullPlan(`unknown-path:${p}`, changedPaths, graph, meta);
  }

  if (!hasStandard) {
    const governanceOnly = changedPaths.every((p) => GOVERNANCE_ALLOWLIST.some((re) => re.test(p)));
    return {
      profile: 'FAST',
      legacyMode: governanceOnly ? 'governance' : 'full',
      reason: governanceOnly ? 'governance-only' : 'docs-only',
      baseSha: meta.baseSha ?? null,
      headSha: meta.headSha ?? null,
      changedPaths,
      affectedWorkspaces: [],
      buildOrderWorkspaces: [],
      runDocsChecks: hasDocs || hasRoadmap,
      runRoadmapChecks: hasRoadmap,
      runAffectedChecks: false,
      runFullSuite: false,
      runNode22: false,
      runE2e: false,
      e2eSuite: 'none',
    };
  }

  const { affected, buildOrder } = computeAffectedWorkspaces(graph, changedPaths);
  const uiAffected =
    affected.includes('@byetevinn/dashboard') ||
    changedPaths.some((p) => p.startsWith('apps/dashboard/'));

  return {
    profile: 'STANDARD',
    legacyMode: 'full',
    reason: uiAffected ? 'standard-ui-affected' : 'standard-non-ui-affected',
    baseSha: meta.baseSha ?? null,
    headSha: meta.headSha ?? null,
    changedPaths,
    affectedWorkspaces: affected,
    buildOrderWorkspaces: buildOrder,
    runDocsChecks: hasDocs || hasRoadmap,
    runRoadmapChecks: hasRoadmap,
    runAffectedChecks: true,
    runFullSuite: false,
    runNode22: false,
    runE2e: uiAffected,
    e2eSuite: uiAffected ? 'smoke' : 'none',
  };
}
