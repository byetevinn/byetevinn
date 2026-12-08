import { languageOf } from './languages-map.js';

/**
 * Versioned generated-file exclusions for code metrics. Precedence: an `include` match always wins
 * (hand-written code stays even inside otherwise generated-looking trees); otherwise any `exclude`
 * match removes the file. Hand-written migrations are NOT excluded generically: only migration
 * metadata (e.g. drizzle snapshots/journal) is. Changing rules requires bumping the version so
 * history can be reprocessed.
 */
export const CODE_FILTER_VERSION = 'cf1';

interface Rule {
  id: string;
  action: 'include' | 'exclude';
  pattern: RegExp;
}

export const CODE_FILTER_RULES: readonly Rule[] = [
  {
    id: 'handwritten-sql-migrations',
    action: 'include',
    pattern: /(^|\/)(drizzle|migrations?)\/[^/]+\.sql$/,
  },
  {
    id: 'lockfiles',
    action: 'exclude',
    pattern:
      /(^|\/)(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/,
  },
  { id: 'snapshots', action: 'exclude', pattern: /(^|\/)__snapshots__\/|\.snap$/ },
  { id: 'drizzle-metadata', action: 'exclude', pattern: /(^|\/)drizzle\/meta\// },
  { id: 'migration-metadata', action: 'exclude', pattern: /(^|\/)migrations?\/meta\// },
  { id: 'build-output', action: 'exclude', pattern: /(^|\/)(dist|build|out|\.next|coverage)\// },
  { id: 'minified', action: 'exclude', pattern: /\.min\.(js|css)$/ },
  { id: 'vendored', action: 'exclude', pattern: /(^|\/)(vendor|node_modules|third_party)\// },
  {
    id: 'generated-markers',
    action: 'exclude',
    pattern: /(^|\/)generated\/|\.generated\.[a-z0-9]+$|\.pb\.go$|_pb2\.py$/,
  },
  {
    id: 'sql-dumps',
    action: 'exclude',
    pattern: /(^|\/)[^/]*(dump[^/]*\.sql|\.dump)(\.gz)?$/i,
  },
];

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
  methodologyVersion?: string;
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
