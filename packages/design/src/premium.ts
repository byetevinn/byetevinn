import { PALETTES, type Palette, type Theme } from './palettes.js';

/**
 * Engineering Premium identity (profile READMEs and the Pages portfolio). It EXTENDS the existing
 * palette instead of replacing it: graphite surfaces and the institutional steel blue come from
 * `PALETTES`; only two derived accents are added, both validated for contrast in the tests.
 * Chart/semantic colours (series, metric catalogue) are untouched.
 */
export interface PremiumPalette extends Palette {
  /** Discreet cyan/teal signature: rules, active states, links in identity assets. */
  signature: string;
  /** Legible steel-blue text/ornament derived from `institutional`. */
  steel: string;
  /** Mid teal usable on both themes (>= 3:1) for non-text glyphs shared across light/dark. */
  glyph: string;
}

const EXTRA: Record<Theme, Pick<PremiumPalette, 'signature' | 'steel'>> = {
  dark: { signature: '#3cc6d4', steel: '#8db3cc' },
  light: { signature: '#0a6c7a', steel: '#3f6178' },
};
const GLYPH = '#168fa0';

export const PREMIUM: Record<Theme, PremiumPalette> = {
  dark: { ...PALETTES.dark, ...EXTRA.dark, glyph: GLYPH },
  light: { ...PALETTES.light, ...EXTRA.light, glyph: GLYPH },
};

/** Compact rules of the identity (documented in docs/design/engineering-premium.md). */
export const PREMIUM_RULES = {
  /** Images that carry text are shown at natural size (<= 350 px wide) so they never scale down on phones. */
  maxNaturalWidth: 350,
  heroWidth: 1200,
  heroHeight: 280,
  chipHeight: 32,
  radius: 8,
} as const;
