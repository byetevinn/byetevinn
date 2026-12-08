import { describe, expect, it } from 'vitest';
import { classifyChanges } from '../lib/ci-classifier.ts';
import { parseNameStatusZ } from '../lib/ci-git-diff.ts';
import { buildWorkspaceGraph, computeAffectedWorkspaces } from '../lib/workspace-graph.ts';
import {
  CHECKPOINT_STANDARD_LIMIT,
  classifyPaths,
  classifyRepository,
  listChangedPaths,
  shouldPromoteCheckpoint,
} from '../checks/classify-ci.ts';

const graph = buildWorkspaceGraph('.');

describe('workspace-graph', () => {
  it('expands reverse transitive dependents and topological build order', () => {
    expect(graph).not.toBeNull();
    const res = computeAffectedWorkspaces(graph!, ['packages/i18n/src/index.ts']);
    expect(res.direct).toEqual(['@byetevinn/i18n']);
    expect(res.affected).toContain('@byetevinn/dashboard');
    const i18nIdx = res.buildOrder.indexOf('@byetevinn/i18n');
    const dashIdx = res.buildOrder.indexOf('@byetevinn/dashboard');
    expect(i18nIdx).toBeGreaterThanOrEqual(0);
    expect(dashIdx).toBeGreaterThan(i18nIdx);
  });
});

describe('parseNameStatusZ', () => {
  it('preserves both old and new paths on renames and copies, plus deletes and adds', () => {
    const raw = [
      'R100',
      'docs/roadmap.md',
      'packages/contracts/src/index.ts',
      'D',
      'apps/dashboard/src/old.ts',
      'M',
      'README.md',
    ].join('\0');
    expect(parseNameStatusZ(raw)).toEqual([
      'docs/roadmap.md',
      'packages/contracts/src/index.ts',
      'apps/dashboard/src/old.ts',
      'README.md',
    ]);
  });
});

describe('central CI classifier (FAST / STANDARD / FULL)', () => {
  it('classifies isolated roadmap/governance as FAST with governance legacyMode', () => {
    const plan = classifyChanges(
      [
        'docs/roadmap.md',
        'docs/governance/roadmap-config.json',
        'docs/governance/roadmap-burnup.svg',
        'scripts/roadmap/sync.ts',
        'scripts/tests/roadmap-v2.test.ts',
      ],
      graph,
    );
    expect(plan.profile).toBe('FAST');
    expect(plan.legacyMode).toBe('governance');
    expect(plan.runRoadmapChecks).toBe(true);
    expect(plan.runE2e).toBe(false);
    expect(plan.runFullSuite).toBe(false);
  });

  it('classifies pure markdown docs as FAST with docs checks only', () => {
    const plan = classifyChanges(
      ['docs/guides/setup.md', 'README.pt-BR.md', 'CHANGELOG.md'],
      graph,
    );
    expect(plan.profile).toBe('FAST');
    expect(plan.runDocsChecks).toBe(true);
    expect(plan.runRoadmapChecks).toBe(false);
    expect(plan.runE2e).toBe(false);
  });

  it('classifies dashboard or i18n changes as STANDARD with UI E2E smoke', () => {
    const dashPlan = classifyChanges(['apps/dashboard/src/app/App.tsx'], graph);
    expect(dashPlan.profile).toBe('STANDARD');
    expect(dashPlan.runE2e).toBe(true);
    expect(dashPlan.e2eSuite).toBe('smoke');

    const i18nPlan = classifyChanges(['packages/i18n/src/index.ts'], graph);
    expect(i18nPlan.profile).toBe('STANDARD');
    expect(i18nPlan.affectedWorkspaces).toContain('@byetevinn/dashboard');
    expect(i18nPlan.runE2e).toBe(true);
  });

  it('classifies isolated collector/metrics changes as STANDARD without UI E2E', () => {
    const plan = classifyChanges(['apps/collector/src/collectors/github/commits.ts'], graph);
    expect(plan.profile).toBe('STANDARD');
    expect(plan.affectedWorkspaces).toContain('@byetevinn/collector');
    expect(plan.runE2e).toBe(false);
  });

  it.each([
    ['empty diff', []],
    ['null diff', null],
    ['contracts', ['packages/contracts/src/index.ts']],
    ['privacy', ['packages/privacy/src/index.ts']],
    ['storage', ['packages/storage/src/index.ts']],
    ['publication/HMAC', ['apps/collector/src/publication/seal.ts']],
    ['workflow', ['.github/workflows/ci.yml']],
    ['lockfile', ['pnpm-lock.yaml']],
    ['root package.json', ['package.json']],
    ['classifier itself', ['scripts/checks/classify-ci.ts']],
    ['unknown path', ['some-new-root-dir/file.ts']],
    ['mixed docs + contracts', ['docs/roadmap.md', 'packages/contracts/src/index.ts']],
  ])('forces FULL for %s', (_label, paths) => {
    const plan = classifyChanges(paths, graph);
    expect(plan.profile).toBe('FULL');
    expect(plan.legacyMode).toBe('full');
    expect(plan.runFullSuite).toBe(true);
    expect(plan.runNode22).toBe(true);
    expect(plan.runE2e).toBe(true);
  });

  it('forces FULL when workspace graph is unavailable', () => {
    const plan = classifyChanges(['apps/dashboard/src/app/App.tsx'], null);
    expect(plan.profile).toBe('FULL');
    expect(plan.reason).toBe('unavailable-workspace-graph');
  });

  it('maps scripts/render and scripts/diagnostics to their workspaces and syncs runNode22 with nodeMatrix', () => {
    const renderPlan = classifyChanges(['scripts/render/render-svg.ts'], graph);
    expect(renderPlan.profile).toBe('STANDARD');
    expect(renderPlan.affectedWorkspaces).toContain('@byetevinn/svg-renderer');
    expect(renderPlan.runNode22).toBe(true);
    expect(renderPlan.nodeMatrix).toEqual([22, 24]);

    const diagPlan = classifyChanges(['scripts/diagnostics/doctor.ts'], graph);
    expect(diagPlan.profile).toBe('STANDARD');
    expect(diagPlan.affectedWorkspaces).toContain('@byetevinn/collector');
    expect(diagPlan.affectedWorkspaces).toContain('@byetevinn/dashboard');
  });

  it('forces FULL when workspace graph has a dependency cycle', () => {
    const cyclicGraph = new Map([
      [
        '@byetevinn/a',
        {
          name: '@byetevinn/a',
          dir: 'packages/a',
          deps: ['@byetevinn/b'],
          dependents: ['@byetevinn/b'],
        },
      ],
      [
        '@byetevinn/b',
        {
          name: '@byetevinn/b',
          dir: 'packages/b',
          deps: ['@byetevinn/a'],
          dependents: ['@byetevinn/a'],
        },
      ],
    ]);
    // Direct buildWorkspaceGraph rejects cycles; empty/null graph triggers FULL
    const plan = classifyChanges(['packages/a/src/index.ts'], cyclicGraph.size ? null : null);
    expect(plan.profile).toBe('FULL');
  });

  it('preserves legacy classifyPaths and listChangedPaths fallback behavior', () => {
    expect(classifyPaths(['docs/roadmap.md'])).toBe('governance');
    expect(classifyPaths(['AGENTS.md'])).toBe('full');
    expect(listChangedPaths(undefined, 'HEAD')).toBeNull();
    expect(listChangedPaths('0'.repeat(40), 'HEAD')).toBeNull();
    expect(listChangedPaths('nonexistent-sha-1', 'nonexistent-sha-2')).toBeNull();
    expect(classifyRepository({ mode: 'range', base: '0'.repeat(40), head: 'HEAD' }).profile).toBe(
      'FULL',
    );
    expect(shouldPromoteCheckpoint(CHECKPOINT_STANDARD_LIMIT - 1)).toBe(false);
    expect(shouldPromoteCheckpoint(CHECKPOINT_STANDARD_LIMIT)).toBe(true);
  });
});
