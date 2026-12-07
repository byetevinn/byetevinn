import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadSealedDataset } from '@byetevinn/privacy';
import { checkStateSerializationPolicy, openStateFs } from '@byetevinn/storage';
import {
  runPublisher,
  type PublisherResult,
} from '../../apps/collector/src/publication/publisher.js';
import {
  buildPublicBundle,
  type Bundle,
} from '../../apps/collector/src/publication/bundle/build.js';
import { PublicStatusSchema } from '../../apps/collector/src/publication/bundle/status.js';

export type PublishCommand = 'validate' | 'prepare' | 'dry-run' | 'run' | 'invalidate';

/** 0 ok (published, unchanged, dry-run, recovered, invalidated, pending) · 1 error · 3 disabled · 4 rejected · 5 stale base · 64 usage. */
export const EXIT = { ok: 0, error: 1, disabled: 3, rejected: 4, staleBase: 5, usage: 64 } as const;

export interface PublishCliArgs {
  command: PublishCommand;
  state: string;
  out: string | null;
  repo: string | null;
  branch: string;
  phase: 'begin' | 'push' | 'all';
  localView: boolean;
}

const USAGE = `Usage: pnpm publish:<validate|prepare|dry-run|run> --state DIR [options]

  validate   build and validate the public bundle in memory (writes nothing)
  prepare    write the validated bundle to --out DIR (staging only, no git)
  dry-run    plan what would change in --repo DIR (the checked-out generated branch); writes nothing
  run        publish to --repo DIR. Disabled unless BYETEVINN_PUBLISH_ENABLED=1 AND the seal key exists
  invalidate withdraw the public data (status invalidated, no dataset/images); same switch as run

  --phase P       run only: begin (durable intent), push (resume from the intent) or all (default)

  --state DIR     private state directory with published/approved.json and published/seal.json
  --out DIR       staging directory (prepare)
  --repo DIR      working copy of the public repository on the publication branch
  --branch NAME   publication branch (default generated; main is refused)

Real runs require BYETEVINN_PUBLIC_REPO=owner/name: the working copy's origin must match it.
The seal key is read ONLY from BYETEVINN_SEAL_KEY (never from arguments or files).`;

export function parsePublishArgs(argv: readonly string[]): PublishCliArgs {
  const { values, positionals } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      state: { type: 'string' },
      out: { type: 'string' },
      repo: { type: 'string' },
      branch: { type: 'string', default: 'generated' },
      phase: { type: 'string', default: 'all' },
      'local-view': { type: 'boolean', default: false },
    },
  });
  const command = positionals[0];
  if (
    command !== 'validate' &&
    command !== 'prepare' &&
    command !== 'dry-run' &&
    command !== 'run' &&
    command !== 'invalidate'
  )
    throw new Error(USAGE);
  const localView = values['local-view'] === true;
  if (localView && command !== 'validate' && command !== 'prepare')
    throw new Error('--local-view is only valid with validate or prepare');
  if (!values.state) throw new Error('--state is required');
  if (command === 'prepare' && !values.out) throw new Error('--out is required');
  if (!['all', 'begin', 'push'].includes(values.phase)) throw new Error('--phase invalid');
  if ((command === 'dry-run' || command === 'run' || command === 'invalidate') && !values.repo)
    throw new Error('--repo is required');
  return {
    command,
    state: values.state,
    out: values.out ?? null,
    repo: values.repo ?? null,
    branch: values.branch,
    phase: values.phase as PublishCliArgs['phase'],
    localView,
  };
}

async function loadBundle(
  a: PublishCliArgs,
  env: NodeJS.ProcessEnv,
  nowIso: string,
): Promise<Bundle> {
  const key = env['BYETEVINN_SEAL_KEY'];
  if (!key) throw new Error('BYETEVINN_SEAL_KEY is required');
  const fs = openStateFs(resolve(a.state), env);
  try {
    const read = async (p: string): Promise<unknown> => {
      const raw = await fs.read(p);
      if (raw === null) throw new Error(`missing state file: ${p}`);
      return JSON.parse(raw);
    };
    const approved = loadSealedDataset(
      await read('published/approved.json'),
      await read('published/seal.json'),
      key,
      { allowLocalOnly: a.localView },
    );
    let previousStatus = null;
    let previousSnapshotSha256: string | null = null;
    if (a.repo) {
      const p = join(resolve(a.repo), 'data/status.json');
      if (existsSync(p)) {
        const parsed = PublicStatusSchema.safeParse(JSON.parse(readFileSync(p, 'utf8')));
        if (parsed.success) {
          previousStatus = parsed.data;
          previousSnapshotSha256 = parsed.data.snapshotSha256;
        }
      }
    }
    return buildPublicBundle({ approved, nowIso, previousStatus, previousSnapshotSha256 });
  } finally {
    await fs.close?.();
  }
}

const describe = (r: PublisherResult): { code: number; message: string } => {
  switch (r.status) {
    case 'rejected':
      return { code: EXIT.rejected, message: `rejected (${r.reason})` };
    case 'stale-base':
      return {
        code: EXIT.staleBase,
        message: 'stale-base (remote kept moving; nothing published)',
      };
    case 'dry-run':
      return {
        code: EXIT.ok,
        message: `dry-run: ${r.changed.length} changed, ${r.removed.length} removed`,
      };
    case 'published':
    case 'recovered':
    case 'invalidated':
      return { code: EXIT.ok, message: `${r.status} ${r.commit.slice(0, 12)}` };
    default:
      return { code: EXIT.ok, message: r.status };
  }
};

export async function runPublish(
  a: PublishCliArgs,
  env: NodeJS.ProcessEnv,
  nowIso = new Date().toISOString(),
): Promise<{ code: number; message: string }> {
  const real = a.command === 'run' || a.command === 'invalidate';
  // Fail closed before touching anything: real publication needs an explicit switch.
  if (real && env['BYETEVINN_PUBLISH_ENABLED'] !== '1')
    return {
      code: EXIT.disabled,
      message: 'publication is disabled (set BYETEVINN_PUBLISH_ENABLED=1 in the authorized job)',
    };
  const key = env['BYETEVINN_SEAL_KEY'];
  if (a.command === 'validate' || a.command === 'prepare') {
    const bundle = await loadBundle(a, env, nowIso);
    const summary = `bundle ok: ${bundle.files.size} files, snapshot ${bundle.snapshotSha256.slice(0, 12)}`;
    if (a.command === 'validate') return { code: EXIT.ok, message: summary };
    for (const [p, c] of bundle.files) {
      const dest = join(resolve(a.out!), p);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, c, 'utf8');
    }
    return { code: EXIT.ok, message: `${summary}; staged in ${a.out}` };
  }
  // Publishing data needs the seal key; WITHDRAWING must work without it (rotated/lost key, bad seal).
  if (!key && a.command !== 'invalidate') throw new Error('BYETEVINN_SEAL_KEY is required');
  const pin = env['BYETEVINN_PUBLIC_REPO'];
  if (real && !pin)
    throw new Error('BYETEVINN_PUBLIC_REPO (owner/name) is required for real publication');
  const fs = openStateFs(resolve(a.state), env);
  try {
    // Fail-closed F49 gate for real publication writes; emergency withdrawal (`invalidate`) stays unblocked.
    const policy = checkStateSerializationPolicy(fs, env, {
      persisting: a.command === 'run',
      emergencyWithdrawal: a.command === 'invalidate',
    });
    if (!policy.allowed) {
      return {
        code: EXIT.disabled,
        message: `${policy.reason} (set BYETEVINN_STATE_SERIALIZED=1 in a serialized runner)`,
      };
    }
    const r = await runPublisher({
      fs,
      repoDir: resolve(a.repo!),
      branch: a.branch,
      ...(key && { sealKey: key }),
      ...(a.command === 'invalidate' && { invalidateReason: 'manual' as const }),
      nowIso,
      dryRun: !real,
      phase: a.phase,
      ...(pin && { expectedRepo: pin }),
    });
    return describe(r);
  } finally {
    await fs.close?.();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const r = await runPublish(parsePublishArgs(process.argv.slice(2)), process.env);
    (r.code === 0 ? console.log : console.error)(`publish: ${r.message}`);
    process.exit(r.code);
  } catch (e) {
    console.error(`publish: ${(e as Error).message.split('\n')[0]}`);
    process.exit(e instanceof Error && e.message.startsWith('Usage') ? EXIT.usage : EXIT.error);
  }
}
