import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { classifyRepository, type ClassificationPlan } from './classify-ci.ts';
import { parseAndVerifyPlan } from '../lib/ci-plan.ts';
import {
  computeInputFingerprint,
  readValidEvidence,
  writeEvidence,
} from '../lib/local-evidence.ts';
import { buildWorkspaceGraph } from '../lib/workspace-graph.ts';

type CheckMode = 'auto' | 'changed' | 'affected' | 'full' | 'release' | 'test-affected';

/** Order matters: build before typecheck (workspace types resolve to dist). */
const FULL_STEPS: Array<[string, string[]]> = [
  ['format', ['format:check']],
  ['lint', ['lint']],
  ['build', ['build']],
  ['verify-build', ['verify:build']],
  ['typecheck', ['typecheck']],
  ['test', ['test']],
  ['lines', ['check:lines']],
  ['duplication', ['check:duplication']],
  ['contracts', ['check:contracts']],
  ['privacy', ['check:privacy']],
  ['links', ['check:links']],
  ['workflows', ['check:workflows']],
  ['version', ['check:version']],
  ['roadmap', ['roadmap:validate']],
];

function runPnpm(name: string, args: string[], env?: NodeJS.ProcessEnv): void {
  console.log(`\n==> ${name}`);
  const res = spawnSync('pnpm', args, {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: env ? { ...process.env, ...env } : process.env,
  });
  if (res.status !== 0) {
    console.error(`\ncheck falhou na etapa: ${name}`);
    process.exit(res.status ?? 1);
  }
}

function runSteps(steps: Array<[string, string[]]>): void {
  for (const [name, args] of steps) runPnpm(name, args);
}

function resolvePlan(): ClassificationPlan {
  const ciPlanRaw = process.env['BYETEVINN_CI_PLAN_JSON'];
  if (process.env['CI'] === 'true') {
    const repository = process.env['GITHUB_REPOSITORY'] ?? 'byetevinn/byetevinn';
    const eventName = process.env['EVENT_NAME'] ?? process.env['GITHUB_EVENT_NAME'];
    const headSha = process.env['CI_HEAD_SHA'] ?? '';
    const baseSha = process.env['CI_BASE_SHA'] ?? '';
    const testedTreeSha = process.env['CI_TESTED_TREE_SHA'] || undefined;
    const parsed = parseAndVerifyPlan(ciPlanRaw, {
      repository,
      ...(eventName ? { eventName } : {}),
      headSha,
      baseSha,
      testedTreeSha,
      allowLegacyV1: true,
    });
    if (!parsed.ok) {
      console.error(`Plano de classificação inválido na CI: ${parsed.reason}`);
      process.exit(1);
    }
    if (parsed.plan.schemaVersion === '2.0.0' && parsed.plan.testedTreeSha) {
      const actualTree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], {
        encoding: 'utf8',
      }).trim();
      if (actualTree !== parsed.plan.testedTreeSha) {
        console.error(
          `Tree mismatch no checkout do job: esperado ${parsed.plan.testedTreeSha}, atual ${actualTree}`,
        );
        process.exit(1);
      }
    }
    return parsed.plan as ClassificationPlan;
  }
  return classifyRepository({ mode: 'local-union', base: 'origin/main' });
}

function runProportional(
  mode: Exclude<CheckMode, 'full' | 'release'>,
  plan: ClassificationPlan,
): void {
  const existingChanged = plan.changedPaths.filter((p) => existsSync(p));
  const graph = buildWorkspaceGraph('.');

  if (mode === 'test-affected') {
    if (plan.profile === 'FAST') {
      if (plan.runRoadmapChecks) {
        runPnpm('roadmap:test', ['exec', 'vitest', 'run', 'scripts/tests/roadmap-v2.test.ts']);
      } else {
        console.log('test:affected — perfil FAST sem testes de workspace aplicáveis.');
      }
      return;
    }
    if (plan.profile === 'FULL') {
      runSteps([
        ['build', ['build']],
        ['test', ['test']],
      ]);
      return;
    }
    const dirs = plan.affectedWorkspaces
      .map((name) => graph?.get(name)?.dir)
      .filter((d): d is string => Boolean(d));
    if (dirs.length === 0) {
      runSteps([
        ['build', ['build']],
        ['test', ['test']],
      ]);
      return;
    }
    const concurrency = process.env['CI'] === 'true' ? '2' : '4';
    const buildFilters = plan.buildOrderWorkspaces.flatMap((ws) => ['--filter', ws]);
    runPnpm('build:affected-dag', [
      `--workspace-concurrency=${concurrency}`,
      ...buildFilters,
      'run',
      'build',
    ]);
    runPnpm('test:affected', ['exec', 'vitest', 'run', ...dirs]);
    return;
  }

  if (plan.profile === 'FAST') {
    if (existingChanged.length > 0) {
      runPnpm('format:changed', ['exec', 'prettier', '--check', '--', ...existingChanged]);
    }
    runSteps([
      ['lines', ['check:lines']],
      ['privacy', ['check:privacy']],
      ['links', ['check:links']],
    ]);
    if (plan.runRoadmapChecks) {
      runPnpm('roadmap', ['roadmap:validate']);
      runPnpm('roadmap:test', ['exec', 'vitest', 'run', 'scripts/tests/roadmap-v2.test.ts']);
    }
    return;
  }

  if (existingChanged.length > 0) {
    runPnpm('format:changed', ['exec', 'prettier', '--check', '--', ...existingChanged]);
    const lintable = existingChanged.filter((p) => /\.(ts|tsx|js|mjs|cjs)$/.test(p));
    if (lintable.length > 0) runPnpm('lint:changed', ['exec', 'eslint', '--', ...lintable]);
  }
  const concurrency = process.env['CI'] === 'true' ? '2' : '4';
  if (plan.buildOrderWorkspaces.length > 0) {
    const buildFilters = plan.buildOrderWorkspaces.flatMap((ws) => ['--filter', ws]);
    runPnpm('build:affected-dag', [
      `--workspace-concurrency=${concurrency}`,
      ...buildFilters,
      'run',
      'build',
    ]);
  }
  if (plan.affectedWorkspaces.length > 0) {
    const tcFilters = plan.affectedWorkspaces.flatMap((ws) => ['--filter', ws]);
    runPnpm('typecheck:affected', [
      `--workspace-concurrency=${concurrency}`,
      ...tcFilters,
      'run',
      'typecheck',
    ]);
  }
  const dirs = plan.affectedWorkspaces
    .map((name) => graph?.get(name)?.dir)
    .filter((d): d is string => Boolean(d));
  if (dirs.length > 0) runPnpm('test:affected', ['exec', 'vitest', 'run', ...dirs]);
  runSteps([
    ['lines', ['check:lines']],
    ['privacy', ['check:privacy']],
    ['workflows', ['check:workflows']],
    ['version', ['check:version']],
    ...(plan.runDocsChecks ? ([['links', ['check:links']]] as Array<[string, string[]]>) : []),
    ...(plan.runRoadmapChecks
      ? ([
          ['roadmap', ['roadmap:validate']],
          ['roadmap:test', ['exec', 'vitest', 'run', 'scripts/tests/roadmap-v2.test.ts']],
        ] as Array<[string, string[]]>)
      : []),
  ]);
}

const arg = (process.argv[2] ?? 'auto') as CheckMode;
const mode: CheckMode = process.env['CI'] === 'true' && arg === 'auto' ? 'full' : arg;
const root = resolve('.');
const startedAt = Date.now();

if (mode === 'release') {
  runSteps(FULL_STEPS);
  runPnpm('version:release', ['check:version', '--release', '--check-tag']);
  runPnpm('dashboard:prod-build', ['--filter', '@byetevinn/dashboard', 'build'], {
    VITE_BASE_PATH: '/byetevinn/',
    VITE_PREVIEW_FIXTURE: '',
  });
  runPnpm('verify-build:prod', ['verify:build']);
  console.log('\npnpm check:release OK');
  process.exit(0);
}

const plan = mode === 'full' && process.env['CI'] !== 'true' ? null : resolvePlan();
const effectiveMode = plan?.profile === 'FULL' && mode !== 'test-affected' ? 'full' : mode;
const relevant = plan ? plan.changedPaths : [];
const localCacheOptIn = process.env['BYETEVINN_LOCAL_CACHE'] === '1';
const fingerprint = localCacheOptIn ? computeInputFingerprint(root, effectiveMode, relevant) : null;
const cached = fingerprint ? readValidEvidence(root, effectiveMode, fingerprint) : null;

if (cached && fingerprint) {
  console.log(
    `check (${effectiveMode}): reutilizando evidência local válida (${fingerprint.slice(0, 12)})`,
  );
  process.exit(0);
}

if (effectiveMode === 'full' || !plan) {
  runSteps(FULL_STEPS);
} else {
  console.log(`check (${effectiveMode}): perfil ${plan.profile} (${plan.reason})`);
  runProportional(effectiveMode, plan);
}

const postFingerprint = computeInputFingerprint(root, effectiveMode, relevant);
if (fingerprint && postFingerprint === fingerprint) {
  writeEvidence(root, effectiveMode, fingerprint, Date.now() - startedAt);
}
console.log(`\npnpm check (${effectiveMode}) OK`);
