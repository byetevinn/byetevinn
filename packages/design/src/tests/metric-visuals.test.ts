import { describe, expect, it } from 'vitest';
import { contrast, METRIC_VISUAL_CATALOG, metricSemanticColor, PALETTES } from '../index.js';

describe('METRIC_VISUAL_CATALOG', () => {
  it('defines 26 metrics with non-empty SVG paths and accessible contrast in both themes', () => {
    const entries = Object.entries(METRIC_VISUAL_CATALOG);
    expect(entries.length).toBe(26);

    for (const [id, spec] of entries) {
      expect(spec.svgPaths.length, `${id} svgPaths`).toBeGreaterThan(0);
      for (const theme of ['light', 'dark'] as const) {
        const fg = metricSemanticColor(id, theme);
        const onSurface = contrast(fg, PALETTES[theme].surface);
        const onBg = contrast(fg, PALETTES[theme].background);
        expect(onSurface, `${id} ${theme} on surface (${fg})`).toBeGreaterThanOrEqual(4.5);
        expect(onBg, `${id} ${theme} on bg (${fg})`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
