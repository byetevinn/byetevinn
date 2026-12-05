import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Transport } from '@byetevinn/github-client';
import { checkStateSerializationPolicy, createNodeFs, openStateFs } from '@byetevinn/storage';
import { parseCli, USAGE, UsageError, type CliArgs } from './args.js';
import { createFileAnchor } from '../publication/anchor.js';
import { buildOpsRecord } from '../pipeline/ops-record.js';
import { runPipeline, type PipelineConfig, type RunReport } from '../pipeline/pipeline.js';
import { buildLiveConfig } from '../collectors/github/runtime.js';
import { readSealKey } from '../publication/seal.js';
import { simulatedCollector } from '../collectors/simulation/simulate.js';

const METHODOLOGY = 'm1';

/** Test seams only (a simulated API); production always uses the real transport and clock. */
export interface CliDeps {
  transport?: Transport;
  now?: () => number;
}

function formatReport(r: RunReport): string {
  const lines = [
    `${r.mode}${r.dryRun ? ' (dry-run)' : ''}: exit ${r.exitCode}`,
    `requests ${r.requests}; events +${r.changes.added} ~${r.changes.updated} -${r.changes.removed}; gaps ${r.gaps}`,
    ...Object.entries(r.byCollector).map(
      ([n, c]) => `  ${n}: complete ${c.complete}, partial ${c.partial}, failed ${c.failed}`,
    ),
    ...(r.codes.length > 0 ? [`limits: ${r.codes.join(', ')}`] : []),
    `coverage: ${r.coverage.map((c) => `${c.source}=${c.status}`).join(' ')}`,
    ...(r.publish
      ? [`dataset: ${r.publish.change}${r.publish.written ? ' (written)' : ' (not written)'}`]
      : []),
    ...(r.reconcile
      ? [
          `reconcile: late ${r.reconcile.late}, changed ${r.reconcile.changed}, removed ${r.reconcile.removed}, removal skipped ${r.reconcile.skippedRemoval}`,
        ]
      : []),
    ...(r.blocked ? [`BLOCKED: ${r.blocked}`] : []),
    ...(r.exitCode === 2
      ? ['PARTIAL: coverage or collection is incomplete; do not treat as complete']
      : []),
  ];
  return lines.join('\n');
}

/** Live mode needs the maintainer's private `authorization.json` and a token; otherwise the run is reported as blocked. */
export async function buildConfig(
  argv: string[],
  env: NodeJS.ProcessEnv,
  now: () => number = Date.now,
  deps: CliDeps = {},
): Promise<PipelineConfig | { blocked: string }> {
  const a = parseCli(argv);
  if (a.help) throw new UsageError('help');
  const seal = readSealKey(env);
  if ('blocked' in seal) return { blocked: seal.blocked };
  // A real, persisting run without the key would leave a snapshot no publisher can verify.
  if (!a.fixtures && !a.dryRun && seal.key === undefined) return { blocked: 'seal-key-missing' };
  const fs = openStateFs(a.stateDir, env);
  // Fail-closed F49 gate: adapters without atomicCrossKeyFencing require explicit runner serialization.
  const policy = checkStateSerializationPolicy(fs, env, { persisting: !a.fixtures && !a.dryRun });
  if (!policy.allowed) {
    await fs.close?.();
    return { blocked: policy.reason ?? 'fencing-requires-serialized-runner' };
  }
  const sealKey = seal.key === undefined ? {} : { sealKey: seal.key };
  if (!a.fixtures) {
    const live = await buildLiveConfig({
      fs,
      env,
      now,
      ...(deps.transport && { transport: deps.transport }),
      base: {
        mode: a.command,
        owner: `cli-${a.command}`,
        methodologyVersion: METHODOLOGY,
        budget: a.budget,
        dryRun: a.dryRun,
        ...(a.from && {
          range: {
            from: `${a.from}T00:00:00Z`,
            to: `${a.to ?? new Date(now()).toISOString().slice(0, 10)}T23:59:59Z`,
          },
        }),
        ...(a.days && { reconcileDays: a.days }),
      },
    });
    if (!live.config) {
      await fs.close?.();
      return { blocked: live.blocked ?? 'blocked' };
    }
    return { ...withContinuity(live.config, a), ...sealKey };
  }
  await fs.close?.();
  const sources = [
    { id: 'sim:1', kinds: ['commits', 'prs', 'issues', 'reviews'] as const },
    { id: 'sim:2', kinds: ['commits', 'prs'] as const },
  ];
  const ids = new Set(sources.map((s) => s.id));
  return {
    mode: a.command,
    fs: createNodeFs(a.stateDir),
    now,
    owner: `cli-${a.command}`,
    methodologyVersion: METHODOLOGY,
    collectors: (['commits', 'prs', 'issues', 'reviews'] as const).map(simulatedCollector),
    sources,
    authorization: { collect: ids, disclose: ids },
    authorized: true,
    synthetic: true,
    bootstrap: true, // fixtures are never a real publication
    ...sealKey,
    ...(a.anchorFile && { anchor: createFileAnchor(a.anchorFile) }),
    budget: a.budget,
    dryRun: a.dryRun,
    ...(a.from && {
      range: {
        from: `${a.from}T00:00:00Z`,
        to: `${a.to ?? new Date(now()).toISOString().slice(0, 10)}T23:59:59Z`,
      },
    }),
    ...(a.days && { reconcileDays: a.days }),
  };
}

/** Real runs: the first publication needs an explicit `--bootstrap`; the anchor is optional but advised. */
function withContinuity(config: PipelineConfig, a: CliArgs): PipelineConfig {
  return {
    ...config,
    bootstrap: a.bootstrap,
    ...(a.anchorFile && { anchor: createFileAnchor(a.anchorFile) }),
  };
}

export async function main(
  argv: string[],
  env: NodeJS.ProcessEnv,
  deps: CliDeps = {},
): Promise<number> {
  let report: RunReport;
  try {
    const parsed = parseCli(argv);
    if (parsed.help) {
      console.log(USAGE);
      return 0;
    }
    const cfg = await buildConfig(argv, env, deps.now ?? Date.now, deps);
    if ('blocked' in cfg) {
      console.error(`BLOCKED: ${cfg.blocked}`);
      return 3;
    }
    const started = Date.now();
    try {
      report = await runPipeline(cfg);
      const durationMs = Date.now() - started;
      if (parsed.out && report.publish?.written) {
        const data = await cfg.fs.read('published/approved.json');
        if (data !== null) {
          await mkdir(dirname(parsed.out), { recursive: true });
          await writeFile(parsed.out, data);
        }
      }
      const runId = /^[A-Za-z0-9_-]{1,40}$/.test(env['GITHUB_RUN_ID'] ?? '')
        ? (env['GITHUB_RUN_ID'] as string)
        : 'local';
      console.log(
        parsed.json
          ? JSON.stringify({ ...report, ops: buildOpsRecord(report, runId, durationMs) })
          : formatReport(report),
      );
      return report.exitCode;
    } finally {
      await cfg.fs.close?.();
    }
  } catch (e) {
    if (e instanceof UsageError) {
      console.error(`${e.message === 'help' ? '' : `usage error: ${e.message}\n`}${USAGE}`);
      return 64;
    }
    console.error('error: pipeline failed (details withheld; see docs/guides/operations.md)');
    return 1;
  }
}

if (process.argv[1]?.endsWith('cli.ts'))
  process.exit(await main(process.argv.slice(2), process.env));
