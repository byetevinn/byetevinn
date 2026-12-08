import { listWorkspaces, type WorkspacePackage } from './workspaces.ts';

export interface WorkspaceNode {
  name: string;
  dir: string;
  deps: string[];
  dependents: string[];
}

export type WorkspaceGraph = Map<string, WorkspaceNode>;

function hasCycle(graph: WorkspaceGraph): boolean {
  const state = new Map<string, 0 | 1 | 2>();
  const dfs = (name: string): boolean => {
    state.set(name, 1);
    for (const dep of graph.get(name)?.deps ?? []) {
      const st = state.get(dep) ?? 0;
      if (st === 1) return true;
      if (st === 0 && dfs(dep)) return true;
    }
    state.set(name, 2);
    return false;
  };
  for (const name of graph.keys()) {
    if ((state.get(name) ?? 0) === 0 && dfs(name)) return true;
  }
  return false;
}

/**
 * Builds the internal workspace dependency graph (`apps/*` and `packages/*`).
 * Returns `null` if the workspace list is empty, malformed, or contains dependency cycles (triggers FULL fallback).
 */
export function buildWorkspaceGraph(root = '.'): WorkspaceGraph | null {
  try {
    const pkgs: WorkspacePackage[] = listWorkspaces(root);
    if (pkgs.length === 0) return null;
    const graph: WorkspaceGraph = new Map();
    for (const pkg of pkgs) {
      if (!pkg.name || graph.has(pkg.name)) return null;
      graph.set(pkg.name, {
        name: pkg.name,
        dir: pkg.dir.replace(/\\/g, '/'),
        deps: [],
        dependents: [],
      });
    }
    for (const pkg of pkgs) {
      const node = graph.get(pkg.name)!;
      const allDeps = {
        ...pkg.json.dependencies,
        ...pkg.json.devDependencies,
        ...pkg.json.peerDependencies,
        ...pkg.json.optionalDependencies,
      };
      for (const depName of Object.keys(allDeps)) {
        if (!graph.has(depName) || depName === pkg.name) continue;
        if (!node.deps.includes(depName)) node.deps.push(depName);
        const depNode = graph.get(depName)!;
        if (!depNode.dependents.includes(pkg.name)) depNode.dependents.push(pkg.name);
      }
    }
    if (hasCycle(graph)) return null;
    return graph;
  } catch {
    return null;
  }
}

/** Finds workspaces directly touched by `paths` (plus explicit extra workspace names), then expands transitive reverse dependents. */
export function computeAffectedWorkspaces(
  graph: WorkspaceGraph,
  paths: readonly string[],
  extraDirectWorkspaces: readonly string[] = [],
): { direct: string[]; affected: string[]; buildOrder: string[] } {
  const direct = new Set<string>(extraDirectWorkspaces.filter((w) => graph.has(w)));
  for (const raw of paths) {
    const p = raw.replace(/\\/g, '/');
    for (const node of graph.values()) {
      const prefix = node.dir.endsWith('/') ? node.dir : `${node.dir}/`;
      if (p === node.dir || p.startsWith(prefix)) direct.add(node.name);
    }
  }

  const affected = new Set<string>(direct);
  const revQueue = [...direct];
  while (revQueue.length > 0) {
    const cur = revQueue.shift()!;
    for (const dep of graph.get(cur)?.dependents ?? []) {
      if (!affected.has(dep)) {
        affected.add(dep);
        revQueue.push(dep);
      }
    }
  }

  const needed = new Set<string>(affected);
  const depQueue = [...affected];
  while (depQueue.length > 0) {
    const cur = depQueue.shift()!;
    for (const dep of graph.get(cur)?.deps ?? []) {
      if (!needed.has(dep)) {
        needed.add(dep);
        depQueue.push(dep);
      }
    }
  }

  const buildOrder: string[] = [];
  const visited = new Set<string>();
  const visit = (name: string): void => {
    if (visited.has(name)) return;
    visited.add(name);
    for (const dep of graph.get(name)?.deps ?? []) {
      if (needed.has(dep)) visit(dep);
    }
    buildOrder.push(name);
  };
  for (const name of [...needed].sort()) visit(name);

  return {
    direct: [...direct].sort(),
    affected: [...affected].sort(),
    buildOrder,
  };
}
