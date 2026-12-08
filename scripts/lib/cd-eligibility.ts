const PROD_ROOT_FILES = new Set(['pnpm-lock.yaml', 'package.json', 'tsconfig.base.json']);
const PROD_WORKSPACE_PREFIXES = [
  'apps/dashboard/',
  'packages/contracts/',
  'packages/i18n/',
  'packages/design/',
];
const NON_PROD_PATTERNS = [/\/tests\//, /\.test\.tsx?$/, /\.spec\.tsx?$/, /\.md$/];

/**
 * Determines whether a set of changed paths on `main` requires a static dashboard Pages deploy.
 * Docs, governance, generated data, collector-only, and test-only changes never trigger CD.
 */
export function isDashboardDeployEligible(paths: readonly string[] | null): boolean {
  if (!paths || paths.length === 0) return false;
  for (const raw of paths) {
    const p = raw.trim().replace(/\\/g, '/');
    if (!p) continue;
    if (PROD_ROOT_FILES.has(p)) return true;
    if (PROD_WORKSPACE_PREFIXES.some((prefix) => p.startsWith(prefix))) {
      if (!NON_PROD_PATTERNS.some((re) => re.test(p))) return true;
    }
  }
  return false;
}
