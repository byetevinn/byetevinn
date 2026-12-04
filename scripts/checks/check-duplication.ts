import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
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
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`relatório sem "${k}"`);
    return v;
  };
  return {
    lines: num('lines'),
    duplicatedLines: num('duplicatedLines'),
    sources: num('sources'),
    clones: num('clones'),
  };
}

/** Rejects a config that lowers sensitivity below the agreed floor (mild, 5 lines, 50 tokens). */
export function configProblems(config: Record<string, unknown>): string[] {
  const problems: string[] = [];
  if (config['mode'] !== 'mild') problems.push('mode deve ser "mild"');
  if (typeof config['minLines'] !== 'number' || config['minLines'] > MAX_MIN_LINES)
    problems.push(`minLines deve ser <= ${MAX_MIN_LINES}`);
  if (typeof config['minTokens'] !== 'number' || config['minTokens'] > MAX_MIN_TOKENS)
    problems.push(`minTokens deve ser <= ${MAX_MIN_TOKENS}`);
  return problems;
}

const ROOT = resolve(fileURLToPath(import.meta.url), '../../..');

/** Runs jscpd (report in a throwaway temp dir, never versioned) and returns the verdict. */
export function checkDuplication(cwd: string = ROOT, configFile = '.jscpd.json'): Verdict {
  const configPath = join(cwd, configFile);
  if (!existsSync(configPath)) throw new Error(`configuração ausente: ${configFile}`);
  const problems = configProblems(JSON.parse(readFileSync(configPath, 'utf8')));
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
    return evaluate(parseTotals(readFileSync(report, 'utf8')));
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
