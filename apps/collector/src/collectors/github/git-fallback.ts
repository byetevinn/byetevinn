import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import type { FileStat } from './filters.js';

export interface GitFallbackOptions {
  /** Local repository path for an AUTHORIZED source (maintainer-configured); undefined = no fallback. */
  repoPath(sourceId: string): string | undefined;
  /** Expected `owner/repo` for `origin` remote verification (prevents homonymous local clones). */
  expectedRepoFullName?: (sourceId: string) => string | undefined;
  /** When true, requires `git branch -r --contains <sha>` so unpushed local commits are rejected. */
  requireRemotePresence?: boolean;
  /** Optional authoritative remote SHA verification (e.g. live remote check / API). */
  verifyRemoteSha?: (sourceId: string, sha: string) => Promise<boolean>;
  timeoutMs?: number;
  maxBufferBytes?: number;
  /** Test seam; defaults to `git` from PATH. */
  gitBinary?: string;
}

export function normalizeGithubRemoteSlug(remoteUrl: string): string | null {
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i.exec(remoteUrl.trim());
  return m ? m[1]!.toLowerCase() : null;
}

export interface GitFallback {
  /** Per-file statistics of a (non-merge) commit, or null when unavailable. Never throws. */
  stats(sourceId: string, sha: string): Promise<FileStat[] | null>;
}

const SHA = /^[0-9a-f]{40}$/;

/**
 * Parses `git diff-tree --numstat -z`: `added\tremoved\tpath\0`, or for renames
 * `added\tremoved\t\0old\0new\0`. Binary files report `-`, counted as zero changed lines.
 */
export function parseNumstatZ(out: string): FileStat[] | null {
  const tokens = out.split('\0');
  const files: FileStat[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (t === '') continue;
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(t);
    if (!m) return null; // anything unexpected invalidates the whole result
    const num = (x: string): number => (x === '-' ? 0 : Number(x));
    let path = m[3]!;
    if (path === '') {
      const to = tokens[i + 2];
      if (to === undefined) return null;
      path = to;
      i += 2;
    }
    const [additions, deletions] = [num(m[1]!), num(m[2]!)];
    if (![additions, deletions].every((n) => Number.isSafeInteger(n))) return null;
    files.push({ filename: path, additions, deletions });
  }
  return files;
}

/**
 * Local Git statistics as a fallback when the API cannot give a complete diff. Safe by
 * construction: only authorized, maintainer-configured local paths; the commit id must be a full
 * hex SHA; arguments are passed as an array (no shell); bounded time and output; no network
 * (`GIT_TERMINAL_PROMPT=0`, no credentials helper); neither paths, URLs, messages nor contents are
 * ever returned or logged.
 */
export function createGitFallback(opts: GitFallbackOptions): GitFallback {
  return {
    async stats(sourceId, sha) {
      const path = opts.repoPath(sourceId);
      if (path === undefined || !SHA.test(sha) || !isAbsolute(path)) return null;
      try {
        if (!statSync(path).isDirectory()) return null;
      } catch {
        return null;
      }
      const gitEnv = {
        PATH: process.env['PATH'] ?? '',
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_OPTIONAL_LOCKS: '0',
        HOME: '/nonexistent',
        LC_ALL: 'C',
      };
      const runGit = (gitArgs: string[]): Promise<string | null> =>
        new Promise((resolve) => {
          execFile(
            opts.gitBinary ?? 'git',
            ['-C', path, ...gitArgs],
            {
              timeout: opts.timeoutMs ?? 30_000,
              maxBuffer: opts.maxBufferBytes ?? 32 * 1024 * 1024,
              env: gitEnv,
              windowsHide: true,
              encoding: 'utf8',
            },
            (err, stdout) => resolve(err ? null : stdout),
          );
        });

      const expectedSlug = opts.expectedRepoFullName?.(sourceId)?.toLowerCase();
      if (expectedSlug) {
        const originUrl = await runGit(['remote', 'get-url', 'origin']);
        if (!originUrl || normalizeGithubRemoteSlug(originUrl) !== expectedSlug) return null;
      }

      const parentsOut = await runGit(['rev-list', '--parents', '-n', '1', sha]);
      if (!parentsOut) return null;
      // Line format: `<sha>` (root) or `<sha> <p1>` (single) or `<sha> <p1> <p2>...` (merge).
      if (parentsOut.trim().split(/\s+/).length > 2) return null;

      if (opts.requireRemotePresence) {
        const remoteRefs = await runGit(['branch', '-r', '--contains', sha]);
        if (!remoteRefs || remoteRefs.trim() === '') return null;
      }

      if (opts.verifyRemoteSha && !(await opts.verifyRemoteSha(sourceId, sha))) {
        return null;
      }

      const diffOut = await runGit([
        '-c',
        'core.quotepath=off',
        'diff-tree',
        '--no-commit-id',
        '--numstat',
        '-r',
        '-M',
        '--root',
        '-z',
        sha,
      ]);
      return diffOut === null ? null : parseNumstatZ(diffOut);
    },
  };
}
