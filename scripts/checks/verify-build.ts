import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { listWorkspaces, type WorkspacePackage } from '../lib/workspaces.js';

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? allFiles(p) : [p];
  });
}

/** Static checks of the build output (artifacts exist, no tests shipped, entries declared). */
export function checkArtifacts(pkg: WorkspacePackage): string[] {
  const problems: string[] = [];
  if (!pkg.json.scripts?.['build']) problems.push(`${pkg.name}: missing build script`);
  const dist = join(pkg.dir, 'dist');
  if (!existsSync(dist)) return [...problems, `${pkg.name}: dist/ not produced`];
  const files = allFiles(dist);
  const js = files.filter((f) => f.endsWith('.js'));
  if (js.length === 0) problems.push(`${pkg.name}: dist has no .js output`);
  if (files.some((f) => /\.(test|spec)\.(js|d\.ts)$/.test(f) || /[\/]tests[\/]/.test(f)))
    problems.push(`${pkg.name}: test files in dist`);
  for (const [key, target] of Object.entries(pkg.json.exports ?? {})) {
    for (const file of [target.default, target.types]) {
      if (!file || !existsSync(join(pkg.dir, file)))
        problems.push(`${pkg.name}: export ${key} -> ${file} missing`);
    }
  }
  return problems;
}

/** Imports the built entry points as Node would (checks resolution across workspaces). */
async function checkImports(pkg: WorkspacePackage): Promise<string[]> {
  const problems: string[] = [];
  for (const [key, target] of Object.entries(pkg.json.exports ?? {})) {
    if (!target.default) continue;
    try {
      const mod = await import(pathToFileURL(resolve(pkg.dir, target.default)).href);
      if (Object.keys(mod as object).length === 0)
        problems.push(`${pkg.name}: export ${key} is empty`);
    } catch (e) {
      problems.push(
        `${pkg.name}: export ${key} failed to import (${e instanceof Error ? e.name : 'error'})`,
      );
    }
  }
  return problems;
}

async function main(): Promise<void> {
  const packages = listWorkspaces();
  const problems: string[] = [];
  for (const pkg of packages) problems.push(...checkArtifacts(pkg), ...(await checkImports(pkg)));
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  console.log(`verify:build OK (${packages.length} packages)`);
}

if (process.argv[1]?.endsWith('verify-build.ts')) await main();
