import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DASHBOARD_KEYS, errorText, tr } from '../i18n.js';

const srcRoot = join(import.meta.dirname, '..', '..', '..');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

describe('dashboard i18n', () => {
  it('has exactly the same keys in EN and PT-BR, none empty', () => {
    const en = Object.keys(DASHBOARD_KEYS.en).sort();
    const pt = Object.keys(DASHBOARD_KEYS['pt-BR']).sort();
    expect(pt).toEqual(en);
    for (const lang of ['en', 'pt-BR'] as const)
      for (const [k, v] of Object.entries(DASHBOARD_KEYS[lang])) expect(v.trim(), k).not.toBe('');
  });

  it('translates every calendar state', () => {
    for (const k of [
      'active',
      'none-observed',
      'partial',
      'no-coverage',
      'unavailable',
      'suppressed',
      'future',
    ])
      expect(DASHBOARD_KEYS['pt-BR'][`cal.kind.${k}`]).toBeTruthy();
  });

  it('no source file contains a U+FFFD replacement character (encoding corruption)', () => {
    const bad = walk(srcRoot).filter(
      (f) =>
        /\.(ts|tsx|css)$/.test(f) && readFileSync(f, 'utf8').includes(String.fromCharCode(0xfffd)),
    );
    expect(bad).toEqual([]);
  });

  it('turns internal error codes into text, never the raw code alone', () => {
    expect(errorText('pt-BR', 'TIMEOUT')).toBe('tempo esgotado');
    expect(errorText('en', 'HTTP_503')).toBe('server response 503');
    expect(errorText('en', 'WHATEVER')).toBe('unknown error');
    expect(tr('pt-BR', 'cmp.reason.duration')).toMatch(/durações/);
  });
});
