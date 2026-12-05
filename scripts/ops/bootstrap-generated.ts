import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { canonicalJson } from '@byetevinn/privacy';
import { validateBundle } from '../../apps/collector/src/publication/bundle/build.js';
import {
  PublicStatusSchema,
  STATUS_SCHEMA_VERSION,
} from '../../apps/collector/src/publication/bundle/status.js';
import { MANIFEST_SCHEMA_VERSION } from '../../apps/collector/src/publication/bundle/manifest.js';

export type BootstrapGeneratedResult =
  { status: 'already-exists' } | { status: 'bootstrapped'; commit: string };

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
  }).trim();

/**
 * Safely and idempotently initializes an empty orphan `generated` branch containing only a
 * minimal `invalidated: true` status and empty manifest (zero private data, zero main history).
 */
export function bootstrapGeneratedBranch(opts: {
  remoteUrl: string;
  authorized: boolean;
  methodologyVersion?: string;
}): BootstrapGeneratedResult {
  if (!opts.authorized) {
    throw new Error('bootstrap-generated requires explicit authorization (--authorize-bootstrap)');
  }
  const work = mkdtempSync(join(tmpdir(), 'bv-boot-gen-'));
  try {
    const existing = git(work, ['ls-remote', '--heads', opts.remoteUrl, 'generated']);
    if (existing.length > 0) return { status: 'already-exists' };

    const status = PublicStatusSchema.parse({
      schemaVersion: STATUS_SCHEMA_VERSION,
      status: 'never',
      timezone: 'America/Sao_Paulo',
      syncIntervalMinutes: 5,
      lastAttemptAt: null,
      lastPartialSyncAt: null,
      lastFullSyncAt: null,
      lastChangeAt: null,
      lastFullReconcileAt: null,
      lastPublicationAt: null,
      methodologyVersion: opts.methodologyVersion ?? 'm1',
      snapshotSha256: '0'.repeat(64),
      invalidated: true,
    });
    const manifest = {
      schemaVersion: MANIFEST_SCHEMA_VERSION,
      methodologyVersion: opts.methodologyVersion ?? 'm1',
      rendererVersion: 'bootstrap',
      snapshotSha256: '0'.repeat(64),
      files: {},
    };
    const statusText = canonicalJson(status) + '\n';
    const manifestText = canonicalJson(manifest) + '\n';
    validateBundle(
      new Map([
        ['data/status.json', statusText],
        ['data/manifest.json', manifestText],
      ]),
    );

    git(work, ['init', '--quiet', '-b', 'generated']);
    mkdirSync(join(work, 'data'), { recursive: true });
    writeFileSync(join(work, 'data/status.json'), statusText, 'utf8');
    writeFileSync(join(work, 'data/manifest.json'), manifestText, 'utf8');
    git(work, ['add', 'data/status.json', 'data/manifest.json']);
    const idEnv = {
      GIT_AUTHOR_NAME: 'byetevinn-state',
      GIT_AUTHOR_EMAIL: 'byetevinn-state@users.noreply.github.com',
      GIT_COMMITTER_NAME: 'byetevinn-state',
      GIT_COMMITTER_EMAIL: 'byetevinn-state@users.noreply.github.com',
    };
    git(
      work,
      [
        'commit',
        '--quiet',
        '--no-verify',
        '-m',
        'chore(generated): inicializar branch publica vazia',
      ],
      idEnv,
    );
    const commit = git(work, ['rev-parse', 'HEAD']);
    git(work, ['push', '--quiet', opts.remoteUrl, 'HEAD:refs/heads/generated']);
    return { status: 'bootstrapped', commit };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      remote: { type: 'string' },
      'authorize-bootstrap': { type: 'boolean', default: false },
    },
  });
  if (!values.remote) {
    console.error('bootstrap-generated: --remote is required');
    process.exit(64);
  }
  const res = bootstrapGeneratedBranch({
    remoteUrl: values.remote,
    authorized: values['authorize-bootstrap'] === true,
  });
  console.log(JSON.stringify(res));
}
