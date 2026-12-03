import { describe, expect, it } from 'vitest';
import { contrast, cssVariables, PALETTES } from '../index.js';

describe('design tokens', () => {
  it('keep AA contrast (4.5:1) for text on background and surface in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      const p = PALETTES[theme];
      for (const bg of [p.background, p.surface]) {
        expect(contrast(p.text, bg), `${theme} text`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.textMuted, bg), `${theme} muted`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(p.accent, bg), `${theme} accent`).toBeGreaterThanOrEqual(3);
        for (const s of p.series)
          expect(contrast(s, bg), `${theme} series`).toBeGreaterThanOrEqual(3);
      }
    }
  });
  it('exposes the brief palette for the dark theme and css variables', () => {
    expect(PALETTES.dark).toMatchObject({
      background: '#0d1117',
      surface: '#161b22',
      border: '#30363d',
      text: '#f0f6fc',
      textMuted: '#8b949e',
      accent: '#3fb950',
      institutional: '#456579',
    });
    expect(cssVariables('dark')).toContain('--bg:#0d1117');
  });
});
