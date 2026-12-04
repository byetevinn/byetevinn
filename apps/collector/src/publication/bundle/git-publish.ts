import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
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
  /** `conflict`: the remote moved (recoverable by re-syncing and re-validating); `refused`: not recoverable here. */
  | { status: 'rejected'; reason: 'conflict' | 'refused' }
  | { status: 'stale-base' };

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
    if (lstatSync(abs).isSymbolicLink()) throw new Error('symlink in managed path refused');
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isSymbolicLink()) throw new Error('symlink in managed path refused');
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
/** The only branch automation may publish to. */
export const AUTHORIZED_BRANCH = 'generated';

export function assertPublishBranch(branch: string): void {
  if (FORBIDDEN_BRANCHES.has(branch)) throw new Error('refusing to publish to a protected branch');
  if (branch !== AUTHORIZED_BRANCH)
    throw new Error(`not the authorized publication branch (${AUTHORIZED_BRANCH})`);
}

/**
 * The working copy's `origin` must be the pinned public repository (`owner/name`): a checkout of
 * any other repository is refused before anything is fetched, staged or pushed.
 */
export function assertOrigin(repoDir: string, pinned: string, remote = 'origin'): void {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(pinned))
    throw new Error('invalid public repository pin');
  const url = git(repoDir, ['remote', 'get-url', remote])
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');
  if (!url.endsWith(`/${pinned}`) && !url.endsWith(`:${pinned}`))
    throw new Error('origin is not the authorized public repository');
}

export function publishBundle(o: PublishOptions): PublishOutcome {
  assertPublishBranch(o.branch);
  assertSafePaths(o.repoDir, o.files);
  const remote = o.remote ?? 'origin';
  assertBoundary(o.repoDir, o.branch);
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
  for (const p of removed) {
    rmSync(join(o.repoDir, p));
    // drop directories left empty (git does not track them, consumers must not see a stale tree)
    for (let d = dirname(join(o.repoDir, p)); d !== resolve(o.repoDir); d = dirname(d))
      if (readdirSync(d).length === 0) rmSync(d, { recursive: true });
      else break;
  }
  git(o.repoDir, ['add', '-A', '--', ...names, ...removed]);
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
  } catch (e) {
    // Rejected: drop the local commit so the working copy matches the remote again. Git's text is
    // only classified, never echoed (it can carry URLs).
    git(o.repoDir, ['reset', '--quiet', '--hard', remoteHead]);
    const text = String((e as { stderr?: unknown }).stderr ?? '');
    return {
      status: 'rejected',
      reason: /non-fast-forward|fetch first|stale info|\[rejected\]/.test(text)
        ? 'conflict'
        : 'refused',
    };
  }
  // Success is what the remote now HAS, not what the push command said.
  git(o.repoDir, ['fetch', '--quiet', remote, o.branch]);
  if (git(o.repoDir, ['rev-parse', `${remote}/${o.branch}`]) !== commit)
    return { status: 'rejected', reason: 'conflict' };
  return { status: 'published', commit, changed: names, removed };
}

/** The checkout must be exactly the authorized branch with nothing pre-staged (it would ride along in our commit). */
function assertBoundary(repoDir: string, branch: string): void {
  if (git(repoDir, ['symbolic-ref', '--short', 'HEAD']) !== branch)
    throw new Error('checked-out branch is not the authorized publication branch');
  if (git(repoDir, ['diff', '--cached', '--name-only']) !== '')
    throw new Error('pre-staged changes refused');
  // Never `reset --hard` over someone else's uncommitted edits to tracked files.
  if (git(repoDir, ['status', '--porcelain', '--untracked-files=no']) !== '')
    throw new Error('working tree has local changes: refusing to overwrite them');
}

/** Re-syncs the working copy with the remote after a conflict (the caller re-validates and retries). */
export function resetToRemote(repoDir: string, branch: string, remote = 'origin'): void {
  assertBoundary(repoDir, branch);
  git(repoDir, ['fetch', '--quiet', remote, branch]);
  git(repoDir, ['reset', '--quiet', '--hard', `${remote}/${branch}`]);
}

/** Every managed file the remote branch holds right now (after a fresh fetch). Empty map when none. */
export function readRemoteFiles(
  repoDir: string,
  branch: string,
  remote = 'origin',
): Map<string, string> {
  git(repoDir, ['fetch', '--quiet', remote, branch]);
  const ref = `${remote}/${branch}`;
  const listed = git(repoDir, ['ls-tree', '-r', '--name-only', ref, '--', ...MANAGED])
    .split('\n')
    .filter(Boolean);
  const out = new Map<string, string>();
  for (const p of listed) {
    if (!/^(data|svg)\/[A-Za-z0-9._-]+$/.test(p)) throw new Error('unexpected remote path');
    out.set(
      p,
      execFileSync('git', ['show', `${ref}:${p}`], {
        cwd: repoDir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    );
  }
  return out;
}

export const remoteHead = (repoDir: string, branch: string, remote = 'origin'): string =>
  git(repoDir, ['rev-parse', `${remote}/${branch}`]);

/** True when the remote holds exactly the expected files (byte for byte, nothing extra, nothing missing). */
export function sameFiles(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
  return a.size === b.size && [...a].every(([p, c]) => b.get(p) === c);
}
