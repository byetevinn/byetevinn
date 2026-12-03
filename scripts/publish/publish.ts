import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadSealedDataset } from '@byetevinn/privacy';
import {
  buildPublicBundle,
  type Bundle,
} from '../../apps/collector/src/publication/bundle/build.js';
import { publishBundle } from '../../apps/collector/src/publication/bundle/git-publish.js';
import { PublicStatusSchema } from '../../apps/collector/src/publication/bundle/status.js';

export type PublishCommand = 'validate' | 'prepare' | 'dry-run' | 'run';

export interface PublishCliArgs {
  command: PublishCommand;
  state: string;
  out: string | null;
  repo: string | null;
  branch: string;
}

const USAGE = `Usage: pnpm publish:<validate|prepare|dry-run|run> --state DIR [options]

  validate   build and validate the public bundle in memory (writes nothing)
  prepare    write the validated bundle to --out DIR (staging only, no git)
  dry-run    plan what would change in --repo DIR (the checked-out generated branch); writes nothing
  run        publish to --repo DIR. Disabled unless BYETEVINN_PUBLISH_ENABLED=1 AND the seal key exists

  --state DIR     private state directory with published/approved.json and published/seal.json
  --out DIR       staging directory (prepare)
  --repo DIR      working copy of the public repository on the publication branch
  --branch NAME   publication branch (default generated; main is refused)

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
    },
  });
  const command = positionals[0];
  if (command !== 'validate' && command !== 'prepare' && command !== 'dry-run' && command !== 'run')
    throw new Error(USAGE);
  if (!values.state) throw new Error('--state is required');
  if (command === 'prepare' && !values.out) throw new Error('--out is required');
  if ((command === 'dry-run' || command === 'run') && !values.repo)
    throw new Error('--repo is required');
  return {
    command,
    state: values.state,
    out: values.out ?? null,
    repo: values.repo ?? null,
    branch: values.branch,
  };
}

function loadBundle(a: PublishCliArgs, env: NodeJS.ProcessEnv, nowIso: string): Bundle {
  const key = env['BYETEVINN_SEAL_KEY'];
  if (!key) throw new Error('BYETEVINN_SEAL_KEY is required');
  const read = (p: string): unknown => JSON.parse(readFileSync(join(resolve(a.state), p), 'utf8'));
  const approved = loadSealedDataset(
    read('published/approved.json'),
    read('published/seal.json'),
    key,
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
}

export function runPublish(
  a: PublishCliArgs,
  env: NodeJS.ProcessEnv,
  nowIso = new Date().toISOString(),
): string {
  const real = a.command === 'run';
  // Fail closed before touching anything: real publication needs an explicit switch.
  if (real && env['BYETEVINN_PUBLISH_ENABLED'] !== '1')
    throw new Error(
      'publication is disabled (set BYETEVINN_PUBLISH_ENABLED=1 in the authorized job)',
    );
  const bundle = loadBundle(a, env, nowIso);
  const summary = `bundle ok: ${bundle.files.size} files, snapshot ${bundle.snapshotSha256.slice(0, 12)}`;
  if (a.command === 'validate') return summary;
  if (a.command === 'prepare') {
    for (const [p, c] of bundle.files) {
      const dest = join(resolve(a.out!), p);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, c, 'utf8');
    }
    return `${summary}; staged in ${a.out}`;
  }
  const r = publishBundle({
    repoDir: resolve(a.repo!),
    branch: a.branch,
    files: bundle.files,
    message: `chore(data): publicar snapshot ${bundle.snapshotSha256.slice(0, 12)}`,
    identity: {
      name: 'byetevinn-publisher',
      email: 'byetevinn-publisher@users.noreply.github.com',
    },
    dryRun: !real,
  });
  return `${summary}; ${r.status}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    console.log(runPublish(parsePublishArgs(process.argv.slice(2)), process.env));
  } catch (e) {
    console.error(`publish: ${(e as Error).message.split('\n')[0]}`);
    process.exit(1);
  }
}
