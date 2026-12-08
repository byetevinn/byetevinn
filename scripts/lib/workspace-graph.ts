import { listWorkspaces, type WorkspacePackage } from './workspaces.ts';

export interface WorkspaceNode {
  name: string;
  dir: string;
  deps: string[];
  dependents: string[];
}

export type WorkspaceGraph = Map<string, WorkspaceNode>;

/**
 * Builds the internal workspace dependency graph (`apps/*` + `packages/*`).
 * Returns `null` if the workspace list is empty or malformed (triggers FULL fallback).
 */
export function buildWorkspaceGraph(root = '.'): WorkspaceGraph | null {
  try {
    const pkgs: WorkspacePackage[] = listWorkspaces(root);
    if (pkgs.length === 0) return null;
    const graph: WorkspaceGraph = new Map();
    for (const pkg of pkgs) {
      if (!pkg.name) return null;
      graph.set(pkg.name, {
        name: pkg.name,
        dir: pkg.dir.replace(/\\/g, '/'),
        deps: [],
        dependents: [],
      });
    }
    for (const pkg of pkgs) {
      const node = graph.get(pkg.name)!;
      const allDeps = { ...pkg.json.dependencies, ...pkg.json.devDependencies };
      for (const depName of Object.keys(allDeps)) {
        if (!graph.has(depName) || depName === pkg.name) continue;
        if (!node.deps.includes(depName)) node.deps.push(depName);
        const depNode = graph.get(depName)!;
        if (!depNode.dependents.includes(pkg.name)) depNode.dependents.push(pkg.name);
      }
    }
    return graph;
  } catch {
    return null;
  }
}

/** Finds workspaces directly touched by `paths`, then expands transitive reverse dependents. */
export function computeAffectedWorkspaces(
  graph: WorkspaceGraph,
  paths: readonly string[],
): { direct: string[]; affected: string[]; buildOrder: string[] } {
  const direct = new Set<string>();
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

  // Topological order of affected workspaces + their transitive build prerequisites.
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
  const visiting = new Set<string>();
  const visit = (name: string): void => {
    if (visited.has(name) || visiting.has(name)) return;
    visiting.add(name);
    for (const dep of graph.get(name)?.deps ?? []) {
      if (needed.has(dep)) visit(dep);
    }
    visiting.delete(name);
    visited.add(name);
    buildOrder.push(name);
  };
  for (const name of [...needed].sort()) visit(name);

  return {
    direct: [...direct].sort(),
    affected: [...affected].sort(),
    buildOrder,
  };
}
