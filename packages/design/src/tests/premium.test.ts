import { describe, expect, it } from 'vitest';
import { contrast } from '../index.js';
import { PREMIUM } from '../premium.js';

describe('Engineering Premium palette', () => {
  for (const theme of ['dark', 'light'] as const) {
    const p = PREMIUM[theme];
    it(`${theme}: signature and steel text pass AA on background and surface`, () => {
      for (const c of [p.signature, p.steel, p.text, p.textMuted])
        for (const bg of [p.background, p.surface])
          expect(contrast(c, bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('the shared glyph colour is a legible non-text mark (>= 3:1) on every surface of both themes', () => {
    for (const theme of ['dark', 'light'] as const)
      for (const bg of [PREMIUM[theme].background, PREMIUM[theme].surface])
        expect(contrast(PREMIUM[theme].glyph, bg)).toBeGreaterThanOrEqual(3);
  });
  it('keeps the functional palette: series and institutional are inherited unchanged', () => {
    expect(PREMIUM.dark.series).toEqual(['#58a6ff', '#3fb950']);
    expect(PREMIUM.light.institutional).toBe('#456579');
  });
});
