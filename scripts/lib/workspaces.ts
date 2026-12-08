import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface WorkspacePackage {
  dir: string;
  name: string;
  json: {
    name: string;
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    exports?: Record<string, { default?: string; types?: string }>;
  };
}

/** Packages under `apps/*` and `packages/*` (mirrors pnpm-workspace.yaml). */
export function listWorkspaces(root = '.'): WorkspacePackage[] {
  const out: WorkspacePackage[] = [];
  for (const group of ['apps', 'packages']) {
    const base = join(root, group);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const file = join(base, name, 'package.json');
      if (!existsSync(file)) continue;
      const json = JSON.parse(readFileSync(file, 'utf8')) as WorkspacePackage['json'];
      out.push({ dir: join(base, name), name: json.name, json });
    }
  }
  return out;
}
