import { createHash } from 'node:crypto';
import { languageOf } from './languages-map.js';

/**
 * Versioned generated-file and migration/DB exclusions for code metrics. Precedence: an `include`
 * match wins when explicitly configured; otherwise any `exclude` match removes the file from
 * adjusted volume while preserving `rawAdded`/`rawRemoved`. Changing rules bumps the version so
 * history can be reprocessed progressively from real diffs.
 */
export const CODE_FILTER_VERSION = 'cf2';

interface Rule {
  id: string;
  action: 'include' | 'exclude';
  pattern: RegExp;
}

export const CODE_FILTER_RULES: readonly Rule[] = [
  {
    id: 'migrations-db',
    action: 'exclude',
    pattern:
      /(^|\/)(drizzle|migrations?|db\/migrations?|db\/migrate|alembic\/versions)\/|(^|\/)\d{4,}[-_][a-z0-9_-]+\.sql$|\.(sqlite3?|db)$/i,
  },
  {
    id: 'lockfiles',
    action: 'exclude',
    pattern:
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|go\.sum|uv\.lock|flake\.lock)$/,
  },
  { id: 'snapshots', action: 'exclude', pattern: /(^|\/)__snapshots__\/|\.snap$/ },
  { id: 'drizzle-metadata', action: 'exclude', pattern: /(^|\/)drizzle\/meta\// },
  { id: 'migration-metadata', action: 'exclude', pattern: /(^|\/)migrations?\/meta\// },
  { id: 'build-output', action: 'exclude', pattern: /(^|\/)(dist|build|out|\.next|coverage)\// },
  { id: 'minified', action: 'exclude', pattern: /\.min\.(js|css)$|\.(js|css)\.map$/ },
  {
    id: 'vendored',
    action: 'exclude',
    pattern: /(^|\/)(vendor|node_modules|third_party|\.venv|__pycache__)\//,
  },
  {
    id: 'generated-markers',
    action: 'exclude',
    pattern: /(^|\/)generated\/|\.generated\.[a-z0-9]+$|\.pb\.go$|_pb2\.py$/,
  },
  {
    id: 'sql-dumps',
    action: 'exclude',
    pattern: /(^|\/)[^/]*(dump[^/]*\.sql|\.dump)(\.gz)?$|\.sql\.gz$/i,
  },
];

export const CODE_FILTER_REVISION = createHash('sha256')
  .update(
    JSON.stringify(
      CODE_FILTER_RULES.map((r) => [r.id, r.action, r.pattern.source, r.pattern.flags]),
    ),
  )
  .digest('hex')
  .slice(0, 8);

export function isExcluded(path: string): { excluded: boolean; rule: string | null } {
  for (const r of CODE_FILTER_RULES)
    if (r.action === 'include' && r.pattern.test(path)) return { excluded: false, rule: r.id };
  for (const r of CODE_FILTER_RULES)
    if (r.action === 'exclude' && r.pattern.test(path)) return { excluded: true, rule: r.id };
  return { excluded: false, rule: null };
}

export interface FileStat {
  filename: string;
  additions: number;
  deletions: number;
}

export interface CodeStats {
  rawAdded: number;
  rawRemoved: number;
  adjAdded: number;
  adjRemoved: number;
  filterVersion: string;
  filterRevision?: string | undefined;
  methodologyVersion?: string | undefined;
  languages: Record<string, number>;
  unclassifiedLines: number;
}

/** Raw sums everything; adjusted drops excluded files. Binary files report 0/0 and add nothing. */
export function codeStats(files: readonly FileStat[]): CodeStats {
  const s: CodeStats = {
    rawAdded: 0,
    rawRemoved: 0,
    adjAdded: 0,
    adjRemoved: 0,
    filterVersion: CODE_FILTER_VERSION,
    filterRevision: CODE_FILTER_REVISION,
    languages: {},
    unclassifiedLines: 0,
  };
  for (const f of files) {
    s.rawAdded += f.additions;
    s.rawRemoved += f.deletions;
    if (!isExcluded(f.filename).excluded) {
      s.adjAdded += f.additions;
      s.adjRemoved += f.deletions;
      const lines = f.additions + f.deletions;
      const lang = languageOf(f.filename);
      if (lang === null) s.unclassifiedLines += lines;
      else s.languages[lang] = (s.languages[lang] ?? 0) + lines;
    }
  }
  return s;
}

/** Verifies RN05/RN06 arithmetic invariants on computed CodeStats. */
export function verifyCodeStatsInvariants(c: CodeStats): boolean {
  if (c.rawAdded < 0 || c.rawRemoved < 0 || c.adjAdded < 0 || c.adjRemoved < 0) return false;
  if (c.adjAdded > c.rawAdded || c.adjRemoved > c.rawRemoved) return false;
  const langSum = Object.values(c.languages).reduce((sum, n) => sum + n, 0);
  return c.adjAdded + c.adjRemoved === langSum + c.unclassifiedLines;
}

/** True only when `code` matches current `cf2` version, technical rule revision, methodology, and invariants. */
export function isCurrentCf2Code(
  c:
    | {
        rawAdded: number;
        rawRemoved: number;
        adjAdded: number;
        adjRemoved: number;
        filterVersion?: string | undefined;
        filterRevision?: string | undefined;
        methodologyVersion?: string | undefined;
        languages?: Record<string, number> | undefined;
        unclassifiedLines?: number | undefined;
      }
    | undefined,
  methodologyVersion?: string,
): boolean {
  if (!c) return false;
  if (c.filterVersion !== CODE_FILTER_VERSION || c.filterRevision !== CODE_FILTER_REVISION) {
    return false;
  }
  if (methodologyVersion !== undefined && c.methodologyVersion !== methodologyVersion) return false;
  return verifyCodeStatsInvariants({
    ...c,
    filterVersion: c.filterVersion,
    languages: c.languages ?? {},
    unclassifiedLines: c.unclassifiedLines ?? 0,
  });
}
