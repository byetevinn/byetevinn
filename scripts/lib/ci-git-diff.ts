import { execFileSync } from 'node:child_process';

export type GitDiffMode = 'range' | 'staged' | 'working' | 'local-union';

const ZERO_SHA = /^0+$/;

/**
 * Parses `git diff --name-status -z -M` output, preserving BOTH old and new paths
 * for renames (`R...`) and copies (`C...`) as required by DEV-03.
 */
export function parseNameStatusZ(raw: string): string[] {
  const tokens = raw.split('\0');
  const paths: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const status = tokens[i++] ?? '';
    if (!status) continue;
    const code = status[0];
    if (code === 'R' || code === 'C') {
      const oldPath = tokens[i++] ?? '';
      const newPath = tokens[i++] ?? '';
      if (oldPath) paths.push(oldPath);
      if (newPath) paths.push(newPath);
    } else {
      const filePath = tokens[i++] ?? '';
      if (filePath) paths.push(filePath);
    }
  }
  return [...new Set(paths)];
}

function runGit(args: string[], cwd?: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

/**
 * Lists changed paths for `staged`, `working`, `local-union` (merge-base..HEAD + staged + unstaged + untracked),
 * or commit `range`. Returns `null` on missing/zero/invalid refs or git failures (triggers FULL fallback).
 */
export function listGitChangedPaths(
  mode: GitDiffMode,
  options: { base?: string | undefined; head?: string | undefined; cwd?: string | undefined } = {},
): string[] | null {
  try {
    if (mode === 'staged') {
      const out = runGit(['diff', '--cached', '--name-status', '-z', '-M'], options.cwd);
      return parseNameStatusZ(out);
    }
    if (mode === 'working') {
      const tracked = runGit(['diff', '--name-status', '-z', '-M', 'HEAD'], options.cwd);
      const untracked = runGit(['ls-files', '--others', '--exclude-standard', '-z'], options.cwd);
      const extra = untracked.split('\0').filter((s) => s.length > 0);
      return [...new Set([...parseNameStatusZ(tracked), ...extra])];
    }
    if (mode === 'local-union') {
      const baseRef = options.base ?? 'origin/main';
      const mergeBase = runGit(['merge-base', baseRef, 'HEAD'], options.cwd).trim();
      if (!mergeBase) return null;
      const committed = runGit(
        ['diff', '--name-status', '-z', '-M', mergeBase, 'HEAD'],
        options.cwd,
      );
      const staged = runGit(['diff', '--cached', '--name-status', '-z', '-M'], options.cwd);
      const unstaged = runGit(['diff', '--name-status', '-z', '-M'], options.cwd);
      const untracked = runGit(['ls-files', '--others', '--exclude-standard', '-z'], options.cwd);
      const extra = untracked.split('\0').filter((s) => s.length > 0);
      return [
        ...new Set([
          ...parseNameStatusZ(committed),
          ...parseNameStatusZ(staged),
          ...parseNameStatusZ(unstaged),
          ...extra,
        ]),
      ];
    }
    const { base, head, cwd } = options;
    if (!base || !head || ZERO_SHA.test(base) || ZERO_SHA.test(head)) return null;
    try {
      const out = runGit(['diff', '--name-status', '-z', '-M', `${base}...${head}`], cwd);
      return parseNameStatusZ(out);
    } catch {
      const out = runGit(['diff', '--name-status', '-z', '-M', base, head], cwd);
      return parseNameStatusZ(out);
    }
  } catch {
    return null;
  }
}
