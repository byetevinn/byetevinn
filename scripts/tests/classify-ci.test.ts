import { describe, expect, it } from 'vitest';
import { classifyPaths, listChangedPaths } from '../checks/classify-ci.js';

describe('CI path classifier', () => {
  it('returns governance only when all changed files are in the strict governance allowlist', () => {
    expect(
      classifyPaths([
        'docs/roadmap.md',
        'docs/governance/roadmap-config.json',
        'docs/governance/roadmap-burnup.svg',
        'docs/governance/roadmap-burndown.svg',
        'docs/governance/roadmap-v2.md',
        'scripts/roadmap/sync.ts',
        'scripts/tests/roadmap-v2.test.ts',
      ]),
    ).toBe('governance');
  });

  it('defaults to full for mixed, unknown, workflow, lockfile, contract or empty diffs', () => {
    expect(classifyPaths([])).toBe('full');
    expect(classifyPaths(null)).toBe('full');
    expect(classifyPaths(['docs/roadmap.md', 'packages/contracts/src/index.ts'])).toBe('full');
    expect(classifyPaths(['.github/workflows/ci.yml'])).toBe('full');
    expect(classifyPaths(['pnpm-lock.yaml'])).toBe('full');
    expect(classifyPaths(['scripts/checks/classify-ci.ts'])).toBe('full');
    expect(classifyPaths(['AGENTS.md'])).toBe('full');
    expect(classifyPaths(['apps/dashboard/src/App.tsx'])).toBe('full');
  });

  it('returns null (full fallback) when base or head SHA is missing, all-zeros or invalid', () => {
    expect(listChangedPaths(undefined, 'HEAD')).toBeNull();
    expect(listChangedPaths('0'.repeat(40), 'HEAD')).toBeNull();
    expect(listChangedPaths('nonexistent-sha-1', 'nonexistent-sha-2')).toBeNull();
  });
});
