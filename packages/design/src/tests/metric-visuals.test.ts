import { describe, expect, it } from 'vitest';
import { contrast, METRIC_VISUAL_CATALOG, metricSemanticColor, PALETTES } from '../index.js';

// Hues approved in #133 (family → exact IDs). Any other ID/hue change must be an explicit decision.
const HUES = {
  green: { dark: '#3fb950', light: '#1a7f37' },
  violet: { dark: '#a371f7', light: '#8250df' },
  red: { dark: '#f85149', light: '#cf222e' },
  blue: { dark: '#58a6ff', light: '#0969da' },
  sky: { dark: '#79c0ff', light: '#0550ae' },
  amber: { dark: '#d29922', light: '#7d5200' },
  gold: { dark: '#e3b341', light: '#7d5200' },
  neutral: { dark: '#8b949e', light: '#57606a' },
} as const;

const EXPECTED: Record<keyof typeof HUES, readonly string[]> = {
  // PR/issue: created green, merged/closed-as-done violet, closed without merge red.
  green: [
    'prsCreated',
    'issuesCreated',
    'officialContributions',
    'activeDays',
    'linesAdded',
    'adjustedVolume',
  ],
  violet: [
    'prsMergedAuthored',
    'prsMergedByMe',
    'issuesClosedAuthored',
    'issuesClosedByMe',
    'linesModified',
    'mergeRate',
  ],
  red: ['prsClosedUnmerged', 'linesRemoved'],
  blue: ['commitsObserved', 'netGrowth'],
  sky: ['reviewsSubmitted', 'avgContributionsPerDay', 'avgCommitsPerActiveDay', 'avgPrsPerWeek'],
  amber: [
    'excludedVolume',
    'currentStreak',
    'medianPrCycleSeconds',
    'medianIssueResolutionSeconds',
  ],
  gold: ['longestStreak'],
  neutral: ['rawVolume'],
};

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

  it('maps every metric to its approved semantic hue in both themes (SEM-01 regression)', () => {
    const seen = new Set<string>();
    for (const [hue, ids] of Object.entries(EXPECTED) as [keyof typeof HUES, string[]][]) {
      for (const id of ids) {
        seen.add(id);
        for (const theme of ['light', 'dark'] as const)
          expect(metricSemanticColor(id, theme), `${id} ${hue} ${theme}`).toBe(HUES[hue][theme]);
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(METRIC_VISUAL_CATALOG).sort());
  });

  it('keeps the criteria-critical pairs: contributions/adjusted green, modified violet, excluded amber, raw neutral', () => {
    expect(METRIC_VISUAL_CATALOG.officialContributions.color).toEqual(HUES.green);
    expect(METRIC_VISUAL_CATALOG.adjustedVolume.color).toEqual(HUES.green);
    expect(METRIC_VISUAL_CATALOG.linesModified.color).toEqual(HUES.violet);
    expect(METRIC_VISUAL_CATALOG.excludedVolume.color).toEqual(HUES.amber);
    expect(METRIC_VISUAL_CATALOG.rawVolume.color).toEqual(HUES.neutral);
  });

  it('paths are static primitives (no markup, scripts or external references)', () => {
    for (const [id, spec] of Object.entries(METRIC_VISUAL_CATALOG))
      for (const d of spec.svgPaths) expect(d, id).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,\s-]+$/);
  });
});
