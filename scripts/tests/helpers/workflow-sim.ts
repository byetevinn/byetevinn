import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { condition, interpolate, type Ctx, type Status } from './workflow-expr.js';

export interface Step {
  name: string;
  id?: string;
  if?: string;
  uses?: string;
  run?: string;
  env: Record<string, string>;
  with: Record<string, string>;
  workingDirectory?: string;
}

export interface Parsed {
  jobIf: string;
  jobEnv: Record<string, string>;
  steps: Step[];
}

const indentOf = (l: string): number => l.length - l.trimStart().length;

/** Minimal reader of the fixed shape used by `ops/workflows/*.yml` (job env, `steps:` with run/env/with/if). */
export function parseTemplate(text: string): Parsed {
  const lines = text.split('\n');
  const jobIf = /^ {4}if: (.*)$/m.exec(text)?.[1] ?? '';
  const envStart = lines.findIndex((l) => l === '    env:');
  const jobEnv: Record<string, string> = {};
  for (let i = envStart + 1; i < lines.length && indentOf(lines[i]!) >= 6; i++) {
    const m = /^ {6}([A-Z_]+): (.*)$/.exec(lines[i]!);
    if (m) jobEnv[m[1]!] = m[2]!;
  }
  const from = lines.findIndex((l) => l === '    steps:');
  const steps: Step[] = [];
  let cur: Step | null = null;
  let section: 'env' | 'with' | null = null;
  for (let i = from + 1; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.trim() === '' || l.trim().startsWith('#')) continue;
    const start = /^ {6}- (.*)$/.exec(l);
    const body = start ? ` ${start[1]}` : l;
    const ind = start ? 8 : indentOf(l);
    if (start) {
      cur = { name: '', env: {}, with: {} };
      steps.push(cur);
      section = null;
    }
    if (!cur) continue;
    const kv = /^ *([\w-]+): ?(.*)$/.exec(body);
    if (!kv) continue;
    const [, k, v] = kv as unknown as [string, string, string];
    if (ind === 8) {
      section = null;
      if (k === 'name') cur.name = v;
      else if (k === 'id') cur.id = v;
      else if (k === 'if') cur.if = v;
      else if (k === 'uses') cur.uses = v.replace(/ #.*/, '');
      else if (k === 'working-directory') cur.workingDirectory = v;
      else if (k === 'env' || k === 'with') section = k;
      else if (k === 'run' && v === '|') {
        const block: string[] = [];
        while (
          i + 1 < lines.length &&
          (lines[i + 1]!.trim() === '' || indentOf(lines[i + 1]!) >= 10)
        )
          block.push(lines[++i]!.slice(10));
        cur.run = block.join('\n');
      } else if (k === 'run') cur.run = v;
    } else if (ind === 10 && section) cur[section][k] = v.replace(/^'(.*)'$/, '$1');
  }
  return { jobIf, jobEnv, steps };
}

export interface StepResult {
  name: string;
  outcome: 'success' | 'failure' | 'skipped';
  output?: string;
}

export interface JobResult {
  ok: boolean;
  steps: StepResult[];
  outputs: Record<string, Record<string, string>>;
  ran: boolean;
}

export interface SimOptions {
  template: string;
  /** Directory that holds the simulated runner workspace (fresh per job run). */
  root: string;
  /** Bare repositories standing in for the private state repo and the public repository. */
  stateRemote: string;
  publicRemote: string;
  event: {
    name: 'schedule' | 'workflow_dispatch';
    schedule?: string;
    inputs?: Record<string, unknown>;
  };
  vars?: Record<string, string>;
  /** Extra environment for the shims (fake world, clock). */
  shimEnv: Record<string, string>;
}

const REPO = resolve(import.meta.dirname, '../../..');
const TSX = join(REPO, 'node_modules/.bin/tsx');

function writeShims(dir: string): void {
  mkdirSync(dir, { recursive: true });
  const pnpm = `#!/bin/bash
cmd="$1"; shift
case "$cmd" in
  install|build) exit 0 ;;
  metrics:*) exec "${TSX}" "${REPO}/scripts/tests/helpers/sim-collector.ts" "\${cmd#metrics:}" "$@" ;;
  publish:*) exec "${TSX}" "${REPO}/scripts/publish/publish.ts" "\${cmd#publish:}" "$@" ;;
  *) echo "unsupported pnpm command: $cmd" >&2; exit 97 ;;
esac
`;
  writeFileSync(join(dir, 'pnpm'), pnpm);
  chmodSync(join(dir, 'pnpm'), 0o755);
}

export function runJob(o: SimOptions): JobResult {
  const parsed = parseTemplate(readFileSync(o.template, 'utf8'));
  const work = mkdtempSync(join(o.root, 'runner-'));
  const shims = join(work, '.shims');
  writeShims(shims);
  const outputs: Record<string, Record<string, string>> = {};
  const outcomes: Record<string, { outcome: string; outputs: Record<string, string> }> = {};
  const ctxBase = (): Ctx => ({
    github: {
      event_name: o.event.name,
      event: { schedule: o.event.schedule ?? '' },
      repository: 'byetevinn/byetevinn',
      ref: 'refs/heads/main',
    },
    inputs: o.event.inputs ?? {},
    vars: { BYETEVINN_AUTOMATION_ENABLED: 'true', ...(o.vars ?? {}) },
    secrets: {
      SOURCE_READ_TOKEN: 'synthetic',
      STATE_REPO_TOKEN: 'synthetic',
      PUBLISH_TOKEN: 'synthetic',
      PUBLICATION_SEAL_KEY: o.shimEnv['SIM_SEAL_KEY'] ?? '',
    },
    steps: outcomes,
  });
  let status: Status = { success: true, failure: false };
  const gate = ctxBase();
  if (!condition(parsed.jobIf, gate, status)) return { ok: false, steps: [], outputs, ran: false };
  const jobEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(parsed.jobEnv)) jobEnv[k] = interpolate(v, ctxBase(), status);
  const results: StepResult[] = [];
  for (const step of parsed.steps) {
    const ctx = { ...ctxBase(), env: { ...jobEnv } };
    const run = condition(step.if, ctx, status);
    const record = (outcome: StepResult['outcome']): void => {
      results.push({ name: step.name, outcome });
      if (step.id) outcomes[step.id] = { outcome, outputs: outputs[step.id] ?? {} };
      if (outcome === 'failure') status = { success: false, failure: true };
    };
    if (!run) {
      record('skipped');
      continue;
    }
    if (step.uses) {
      const path = step.with['path'];
      if (path === '.private-state' || path === '.generated') {
        const remote = path === '.generated' ? o.publicRemote : o.stateRemote;
        const args = path === '.generated' ? ['-b', 'generated'] : [];
        execFileSync('git', ['clone', '--quiet', ...args, remote, join(work, path)], {
          stdio: 'ignore',
        });
      }
      record('success');
      continue;
    }
    const out = join(work, `.out-${results.length}`);
    writeFileSync(out, '');
    const env: Record<string, string> = {
      PATH: `${shims}:${process.env['PATH']}`,
      HOME: process.env['HOME'] ?? work,
      GITHUB_OUTPUT: out,
      ...jobEnv,
      ...o.shimEnv,
    };
    for (const [k, v] of Object.entries(step.env)) env[k] = interpolate(v, ctx, status);
    const script = join(work, `.step-${results.length}.sh`);
    writeFileSync(script, step.run ?? '');
    const r = spawnSync('bash', ['-eo', 'pipefail', script], {
      cwd: step.workingDirectory ? join(work, step.workingDirectory) : work,
      env,
      encoding: 'utf8',
    });
    const kv = Object.fromEntries(
      readFileSync(out, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
    );
    if (step.id) outputs[step.id] = kv;
    const failed = r.status !== 0;
    record(failed ? 'failure' : 'success');
    results[results.length - 1]!.output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  }
  return { ok: results.every((s) => s.outcome !== 'failure'), steps: results, outputs, ran: true };
}
