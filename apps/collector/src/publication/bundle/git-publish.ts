import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

export interface GitIdentity {
  name: string;
  email: string;
}

export interface PublishOptions {
  /** Working copy of the PUBLIC repository checked out on the publication branch. */
  repoDir: string;
  branch: string;
  remote?: string;
  files: ReadonlyMap<string, string>;
  message: string;
  /** Dedicated operational identity (identifiable commits; excluded from the maintainer's own metrics). */
  identity: GitIdentity;
  dryRun?: boolean;
}

export type PublishOutcome =
  | { status: 'unchanged' }
  | { status: 'dry-run'; changed: string[]; removed: string[] }
  | { status: 'published'; commit: string; changed: string[]; removed: string[] }
  | { status: 'rejected' | 'stale-base' };

const MANAGED = ['data', 'svg'] as const;
const FORBIDDEN_BRANCHES = new Set(['main', 'master']);

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
  }).trim();

function listManaged(root: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    const abs = join(root, rel);
    if (!existsSync(abs)) return;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(r);
      else out.push(r);
    }
  };
  for (const m of MANAGED) walk(m);
  return out.sort();
}

function assertSafePaths(root: string, files: ReadonlyMap<string, string>): void {
  for (const p of files.keys()) {
    const abs = resolve(root, p);
    if (!/^(data|svg)\/[A-Za-z0-9._-]+$/.test(p) || !abs.startsWith(resolve(root) + sep))
      throw new Error('publication path refused');
  }
}

/**
 * Selective, single-commit publication of a validated bundle. It never force-pushes, never touches
 * `main`, only manages `data/` and `svg/`, rejects a base that moved (compare-and-swap through the
 * fast-forward-only push) and creates no commit when nothing changed. Publication failure is reported,
 * not hidden: the caller must NOT promote a success status before this returns `published`.
 */
export function publishBundle(o: PublishOptions): PublishOutcome {
  if (FORBIDDEN_BRANCHES.has(o.branch))
    throw new Error('refusing to publish to a protected branch');
  assertSafePaths(o.repoDir, o.files);
  const remote = o.remote ?? 'origin';
  git(o.repoDir, ['fetch', '--quiet', remote, o.branch]);
  const remoteHead = git(o.repoDir, ['rev-parse', `${remote}/${o.branch}`]);
  if (git(o.repoDir, ['rev-parse', 'HEAD']) !== remoteHead) return { status: 'stale-base' };

  const existing = listManaged(o.repoDir);
  const removed = existing.filter((p) => !o.files.has(p));
  const changed = [...o.files].filter(([p, c]) => {
    const abs = join(o.repoDir, p);
    return !existsSync(abs) || readFileSync(abs, 'utf8') !== c;
  });
  if (changed.length === 0 && removed.length === 0) return { status: 'unchanged' };
  const names = changed.map(([p]) => p);
  if (o.dryRun) return { status: 'dry-run', changed: names, removed };

  for (const [p, c] of changed) {
    mkdirSync(dirname(join(o.repoDir, p)), { recursive: true });
    writeFileSync(join(o.repoDir, p), c, 'utf8');
  }
  for (const p of removed) rmSync(join(o.repoDir, p));
  git(o.repoDir, ['add', '-A', '--', ...MANAGED]);
  const idEnv = {
    GIT_AUTHOR_NAME: o.identity.name,
    GIT_AUTHOR_EMAIL: o.identity.email,
    GIT_COMMITTER_NAME: o.identity.name,
    GIT_COMMITTER_EMAIL: o.identity.email,
  };
  git(o.repoDir, ['commit', '--quiet', '--no-verify', '-m', o.message], idEnv);
  const commit = git(o.repoDir, ['rev-parse', 'HEAD']);
  try {
    git(o.repoDir, ['push', '--quiet', remote, `HEAD:refs/heads/${o.branch}`]);
  } catch {
    // Rejected (remote moved or refused): drop the local commit so the working copy matches the remote again.
    git(o.repoDir, ['reset', '--quiet', '--hard', remoteHead]);
    return { status: 'rejected' };
  }
  return { status: 'published', commit, changed: names, removed };
}
