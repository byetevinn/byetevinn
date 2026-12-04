import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

export type CiMode = 'governance' | 'full';

const GOVERNANCE_ALLOWLIST: readonly RegExp[] = [
  /^docs\/roadmap\.md$/,
  /^docs\/governance\/(?:roadmap-config\.json|roadmap-burnup\.svg|roadmap-burndown\.svg|roadmap-v2\.md)$/,
  /^scripts\/roadmap\/[^/]+\.ts$/,
  /^scripts\/tests\/roadmap-v2\.test\.ts$/,
];

const ZERO_SHA = /^0+$/;

/**
 * Classifies a set of changed repository paths conservatively.
 * Returns `'governance'` ONLY when every changed path matches the strict governance allowlist;
 * empty, unknown, mixed, workflow, lockfile, contract or unavailable diffs always return `'full'`.
 */
export function classifyPaths(paths: readonly string[] | null): CiMode {
  if (!paths || paths.length === 0) return 'full';
  for (const p of paths) {
    const clean = p.trim();
    if (!clean) return 'full';
    if (!GOVERNANCE_ALLOWLIST.some((re) => re.test(clean))) return 'full';
  }
  return 'governance';
}

export function listChangedPaths(
  base: string | undefined,
  head: string | undefined,
): string[] | null {
  if (!base || !head || ZERO_SHA.test(base) || ZERO_SHA.test(head)) return null;
  try {
    const out = execFileSync(
      'git',
      ['diff', '--name-only', '-z', '--diff-filter=ACDMRT', base, head],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 },
    );
    return out.split('\0').filter((s) => s.length > 0);
  } catch {
    return null;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const base = process.env['CI_BASE_SHA'];
  const head = process.env['CI_HEAD_SHA'];
  const changed = listChangedPaths(base, head);
  const mode = classifyPaths(changed);
  const ghOut = process.env['GITHUB_OUTPUT'];
  if (ghOut) appendFileSync(ghOut, `mode=${mode}\n`, 'utf8');
  console.log(JSON.stringify({ mode, changedCount: changed?.length ?? null }));
}
