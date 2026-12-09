import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const EXPECTED_MILESTONES: Record<string, number> = {
  'v0.7.0': 2,
  'v0.7.1': 7,
  'v0.7.2': 8,
  'v0.8.0': 3,
  'v0.9.0': 4,
  'v1.0.0-rc.1': 5,
  'v1.0.0': 1,
  'v1.1.0': 6,
};

export interface VersionCheckOptions {
  requireChangelogEntry?: boolean;
  checkTagConflict?: boolean;
}

export function checkVersionGovernance(root: string, options: VersionCheckOptions = {}): string[] {
  const problems: string[] = [];
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
    version?: unknown;
  };
  const version = typeof pkg.version === 'string' ? pkg.version.trim() : '';
  if (!SEMVER_RE.test(version)) {
    problems.push(`package.json version is not valid SemVer: "${String(pkg.version)}"`);
    return problems;
  }

  const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8');
  if (!/^##\s+\[?Unreleased\]?/m.test(changelog)) {
    problems.push('CHANGELOG.md is missing "## Unreleased"');
  }

  const isRelease = options.requireChangelogEntry || (version !== '0.0.0' && !/-dev/.test(version));
  if (isRelease) {
    const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const headingRe = new RegExp(
      `^##\\s+\\[?v?${escaped}\\]?(?:\\s+-\\s+\\d{4}-\\d{2}-\\d{2})?`,
      'm',
    );
    if (!headingRe.test(changelog)) {
      problems.push(`CHANGELOG.md is missing release section for v${version}`);
    }
  }

  const roadmapCfg = JSON.parse(
    readFileSync(resolve(root, 'docs/governance/roadmap-config.json'), 'utf8'),
  ) as { releases?: Array<{ version: string; milestone: number }> };
  const releases = roadmapCfg.releases ?? [];
  for (const [ver, milestone] of Object.entries(EXPECTED_MILESTONES)) {
    const found = releases.find((r) => r.version === ver);
    if (!found || found.milestone !== milestone) {
      problems.push(
        `roadmap-config.json release ${ver} expected milestone ${milestone}, got ${found?.milestone ?? 'missing'}`,
      );
    }
  }

  if (options.checkTagConflict && isRelease) {
    try {
      const tagOut = execFileSync('git', ['tag', '--list', `v${version}`], {
        cwd: root,
        encoding: 'utf8',
      }).trim();
      if (tagOut === `v${version}`) {
        problems.push(`git tag v${version} already exists`);
      }
    } catch {
      problems.push('failed to inspect git tags');
    }
  }

  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = new Set(process.argv.slice(2));
  const problems = checkVersionGovernance(resolve('.'), {
    requireChangelogEntry: args.has('--release'),
    checkTagConflict: args.has('--check-tag'),
  });
  if (problems.length > 0) {
    for (const p of problems) console.error(p);
    process.exit(1);
  }
  console.log('check:version OK');
}
