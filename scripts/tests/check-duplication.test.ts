import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkDuplication,
  configProblems,
  evaluate,
  parseTotals,
} from '../checks/check-duplication.js';

const base = mkdtempSync(join(tmpdir(), 'dup-fixture-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

const CONFIG = {
  minLines: 5,
  minTokens: 50,
  mode: 'mild',
  format: ['typescript'],
  pattern: 'src/**/*.ts',
  gitignore: false,
  reporters: ['json'],
};

/** A distinct function body per index: no two share a token run. */
const unique = (i: number): string =>
  Array.from(
    { length: 12 },
    (_, k) => `export const v${i}_${k} = (n: number): number => n * ${i * 97 + k} + ${k * 31 + i};`,
  ).join('\n');

const block = Array.from(
  { length: 30 },
  (_, k) =>
    `  const step${k} = (input: number) => input * ${k + 3} + total;\n  total += step${k}(${k});`,
).join('\n');
const cloned = `export function run(total: number): number {\n${block}\n  return total;\n}\n`;

function project(files: Record<string, string>, config: object = CONFIG): string {
  const dir = mkdtempSync(join(base, 'p-'));
  mkdirSync(join(dir, 'src'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, 'src', name), text);
  writeFileSync(join(dir, '.jscpd.json'), JSON.stringify(config));
  return dir;
}

const totals = (duplicatedLines: number, lines: number) => ({
  lines,
  duplicatedLines,
  sources: 3,
  clones: duplicatedLines > 0 ? 1 : 0,
});

describe('gate verdict (limit 3.00%)', () => {
  it.each([
    [0, 100, true],
    [3, 100, true],
    [300, 10_000, true], // exactly 3.00%
    [4, 100, false],
    [301, 10_000, false], // 3.01%
    [30_001, 1_000_000, false], // 3.0001% would print as 3.00 and must still be blocked
  ])('%i/%i duplicated lines -> approved=%s', (dup, lines, ok) => {
    expect(evaluate(totals(dup, lines)).ok).toBe(ok);
  });

  it('an empty analysis is an error, never a pass', () => {
    expect(evaluate({ lines: 0, duplicatedLines: 0, sources: 0, clones: 0 }).ok).toBe(false);
  });

  it('rejects a report without the expected fields', () => {
    expect(() => parseTotals('{}')).toThrow(/sem "lines"/);
    expect(() => parseTotals('{"statistics":{"total":{"lines":"x"}}}')).toThrow();
  });

  it('rejects a config that lowers sensitivity', () => {
    expect(configProblems(CONFIG)).toEqual([]);
    expect(configProblems({ ...CONFIG, minLines: 20, minTokens: 200, mode: 'weak' })).toHaveLength(
      3,
    );
  });
});

describe('real jscpd run on isolated synthetic projects', () => {
  it('approves code without duplication', () => {
    const v = checkDuplication(
      project({ 'a.ts': unique(1), 'b.ts': unique(2), 'c.ts': unique(3) }),
    );
    expect(v).toMatchObject({ ok: true, percent: 0 });
  });

  it('blocks a project dominated by one cloned block', () => {
    const v = checkDuplication(project({ 'a.ts': cloned, 'b.ts': cloned, 'c.ts': cloned }));
    expect(v.ok).toBe(false);
    expect(v.percent).toBeGreaterThan(3);
    expect(v.message).toMatch(/excede 3%/);
  });

  it('fails (does not pass) when nothing matched, and on a weakened config', () => {
    expect(() => checkDuplication(project({}))).toThrow(/jscpd falhou/);
    expect(() =>
      checkDuplication(project({ 'a.ts': cloned }, { ...CONFIG, minLines: 50 })),
    ).toThrow(/enfraquecida/);
  });

  it('fails when the config is missing or the tool cannot run it', () => {
    expect(() => checkDuplication(join(base, 'nope'))).toThrow(/ausente/);
    const dir = project({ 'a.ts': unique(1) });
    writeFileSync(join(dir, '.jscpd.json'), '{ not json');
    expect(() => checkDuplication(dir)).toThrow();
  });
});
