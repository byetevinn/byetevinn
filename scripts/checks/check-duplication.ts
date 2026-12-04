import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Global ceiling for hand-written production code (AGENTS.md §6). Never raised to pass a run. */
export const MAX_DUPLICATION_PERCENT = 3;
/** Sensitivity floor: the config may be stricter, never looser (no hiding duplication). */
const MAX_MIN_LINES = 5;
const MAX_MIN_TOKENS = 50;

export interface DuplicationTotals {
  lines: number;
  duplicatedLines: number;
  sources: number;
  clones: number;
}

export interface Verdict {
  ok: boolean;
  percent: number;
  message: string;
}

/** Percentage of duplicated lines (jscpd's own metric: duplicatedLines / lines). */
export function percentOf(t: DuplicationTotals): number {
  return t.lines === 0 ? 0 : (t.duplicatedLines / t.lines) * 100;
}

/**
 * Exact comparison in integers (`dup * 100 <= max * lines`): a value that merely rounds to the limit
 * (3.004% shows as 3.00%) is still blocked. An empty analysis is an error, never a pass.
 */
export function evaluate(t: DuplicationTotals, max = MAX_DUPLICATION_PERCENT): Verdict {
  const percent = percentOf(t);
  const shown = `${percent.toFixed(2)}% (${t.duplicatedLines}/${t.lines} linhas, ${t.clones} blocos, ${t.sources} arquivos)`;
  if (t.sources <= 0 || t.lines <= 0) {
    return { ok: false, percent, message: `análise vazia: nenhum arquivo analisado (${shown})` };
  }
  const ok = t.duplicatedLines * 100 <= max * t.lines;
  return {
    ok,
    percent,
    message: ok ? `duplicação ${shown} <= ${max}%` : `duplicação ${shown} excede ${max}%`,
  };
}

export function parseTotals(json: string): DuplicationTotals {
  const total = (JSON.parse(json) as { statistics?: { total?: Record<string, unknown> } })
    .statistics?.total;
  const num = (k: string): number => {
    const v = total?.[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 0)
      throw new Error(`relatório inválido: "${k}" deve ser inteiro não negativo`);
    return v;
  };
  const t = {
    lines: num('lines'),
    duplicatedLines: num('duplicatedLines'),
    sources: num('sources'),
    clones: num('clones'),
  };
  if (t.duplicatedLines > t.lines) throw new Error('relatório incoerente: duplicadas > linhas');
  if (t.clones > 0 && t.duplicatedLines === 0)
    throw new Error('relatório incoerente: blocos sem linhas');
  const pct = total?.['percentage'];
  if (typeof pct === 'number' && Math.abs(pct - percentOf(t)) > 1e-6)
    throw new Error('relatório incoerente: percentual diverge de duplicadas/linhas');
  return t;
}

/**
 * The agreed scope of the production gate. A config that narrows `pattern`/`format`, drops an
 * exclusion or adds one silently shrinks the denominator, so it is rejected. A legitimate change is a
 * reviewed PR that edits this constant, `.jscpd.json` and docs/quality/duplication.md together.
 */
export const PRODUCTION_SCOPE = {
  pattern: '{apps,packages,scripts}/**/*.{ts,tsx,js,jsx,mjs,cjs,css}',
  format: ['typescript', 'tsx', 'javascript', 'jsx', 'css'],
  gitignore: true,
  ignore: [
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.vite/**',
    '**/test-results/**',
    '**/playwright-report/**',
    '**/*.d.ts',
    '**/tests/**',
    '**/*.test.*',
    '**/*.spec.*',
    '**/fixtures/**',
  ],
} as const;

export interface Policy {
  /** Exact scope the config must declare (null only for isolated synthetic fixtures). */
  scope: typeof PRODUCTION_SCOPE | null;
  /** Directories scanned to count the files the gate must analyze. */
  roots: readonly string[];
  /** Share of eligible files that must appear in the report (tiny files below minTokens are skipped). */
  minCoverage: number;
}

export const PRODUCTION: Policy = {
  scope: PRODUCTION_SCOPE,
  roots: ['apps', 'packages', 'scripts'],
  minCoverage: 0.9,
};

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join('\0') === [...b].sort().join('\0');

/** Rejects a config that lowers sensitivity or changes the agreed scope. */
export function configProblems(
  config: Record<string, unknown>,
  scope: Policy['scope'] = null,
): string[] {
  const problems: string[] = [];
  if (config['mode'] !== 'mild') problems.push('mode deve ser "mild"');
  if (typeof config['minLines'] !== 'number' || config['minLines'] > MAX_MIN_LINES)
    problems.push(`minLines deve ser <= ${MAX_MIN_LINES}`);
  if (typeof config['minTokens'] !== 'number' || config['minTokens'] > MAX_MIN_TOKENS)
    problems.push(`minTokens deve ser <= ${MAX_MIN_TOKENS}`);
  if (scope) {
    const list = (k: string): string[] => (Array.isArray(config[k]) ? (config[k] as string[]) : []);
    if (config['pattern'] !== scope.pattern) problems.push('pattern diverge do escopo acordado');
    if (!sameSet(list('format'), scope.format)) problems.push('format diverge do escopo acordado');
    if (!sameSet(list('ignore'), scope.ignore))
      problems.push('ignore diverge das exclusões acordadas');
    if (config['gitignore'] !== scope.gitignore)
      problems.push('gitignore diverge do escopo acordado');
  }
  return problems;
}

const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'coverage',
  '.vite',
  'test-results',
  'playwright-report',
  'tests',
  'fixtures',
]);
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|css)$/;

/** Hand-written production files the gate is supposed to analyze (same exclusions as the scope). */
export function eligibleFiles(cwd: string, roots: readonly string[]): number {
  const walk = (dir: string): number =>
    readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
      if (e.isDirectory()) return n + (SKIP_DIRS.has(e.name) ? 0 : walk(join(dir, e.name)));
      return n + (CODE.test(e.name) && !/\.(d\.ts|test\.\w+|spec\.\w+)$/.test(e.name) ? 1 : 0);
    }, 0);
  return roots.reduce((n, r) => n + (existsSync(join(cwd, r)) ? walk(join(cwd, r)) : 0), 0);
}

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');

/** Runs jscpd (report in a throwaway temp dir, never versioned) and returns the verdict. */
export function checkDuplication(
  cwd: string = ROOT,
  configFile = '.jscpd.json',
  policy: Policy = PRODUCTION,
): Verdict {
  const configPath = join(cwd, configFile);
  if (!existsSync(configPath)) throw new Error(`configuração ausente: ${configFile}`);
  const problems = configProblems(JSON.parse(readFileSync(configPath, 'utf8')), policy.scope);
  if (problems.length > 0) throw new Error(`configuração enfraquecida: ${problems.join('; ')}`);
  const out = mkdtempSync(join(tmpdir(), 'jscpd-'));
  try {
    const bin = join(ROOT, 'node_modules/.bin/jscpd');
    const res = spawnSync(bin, ['-c', configPath, '-o', out, '--no-colors', '--fail-on-empty'], {
      cwd,
      encoding: 'utf8',
    });
    const report = join(out, 'jscpd-report.json');
    if (res.error || res.status !== 0 || !existsSync(report)) {
      const why = res.error?.message ?? res.stderr.trim().split('\n').slice(-1)[0] ?? '';
      throw new Error(`jscpd falhou (status ${res.status ?? 'n/a'}): ${why}`);
    }
    const totals = parseTotals(readFileSync(report, 'utf8'));
    const eligible = eligibleFiles(cwd, policy.roots);
    if (totals.sources < eligible * policy.minCoverage)
      throw new Error(
        `escopo reduzido: ${totals.sources} arquivos analisados de ${eligible} elegíveis (mínimo ${Math.round(policy.minCoverage * 100)}%)`,
      );
    return evaluate(totals);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const v = checkDuplication();
    console.log(v.message);
    if (!v.ok) process.exit(1);
  } catch (e) {
    console.error(`check:duplication erro: ${(e as Error).message}`);
    process.exit(2);
  }
}
