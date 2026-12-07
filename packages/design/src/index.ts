/**
 * Shared visual identity for READMEs, SVGs and the dashboard. Semantic tokens only; themes map
 * them to concrete values. The dark palette follows the direction in the project brief (a
 * GitHub-like, sober language) without copying GitHub's UI.
 */
export { PALETTES, type Theme, type Palette } from './palettes.js';
import { PALETTES, type Theme } from './palettes.js';

export const SPACING = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const RADIUS = { sm: 4, md: 6, lg: 12 } as const;
export const MOTION = {
  feedback: 120,
  press: 100,
  tooltip: 150,
  card: 160,
  theme: 180,
  dropdown: 180,
  tab: 200,
  range: 240,
  chart: 420,
} as const;
export const FONT = {
  sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif",
  mono: "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace",
  /** Tabular numerals for metrics so figures align. */
  numeric: 'font-variant-numeric: tabular-nums;',
} as const;

/** Relative luminance (WCAG 2.x) and contrast ratio, used by tests and to pick legible pairs. */
export function luminance(hex: string): number {
  const c = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** CSS custom properties for a theme (dashboard) — same tokens the SVGs use. */
export function cssVariables(theme: Theme): string {
  const p = PALETTES[theme];
  return [
    `--bg:${p.background}`,
    `--surface:${p.surface}`,
    `--border:${p.border}`,
    `--text:${p.text}`,
    `--muted:${p.textMuted}`,
    `--accent:${p.accent}`,
    `--institutional:${p.institutional}`,
    `--warning:${p.warning}`,
    `--danger:${p.danger}`,
    `--series-a:${p.series[0]}`,
    `--series-b:${p.series[1]}`,
  ].join(';');
}

export * from './metric-visuals.js';
export * from './premium.js';
