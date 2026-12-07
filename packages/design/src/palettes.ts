/** Base semantic palettes (dark follows a GitHub-like, sober direction without copying its UI). */
export type Theme = 'light' | 'dark';

export interface Palette {
  background: string;
  surface: string;
  surfaceHover: string;
  surfaceActive: string;
  border: string;
  borderHover: string;
  text: string;
  textMuted: string;
  accent: string;
  accentMuted: string;
  institutional: string;
  warning: string;
  danger: string;
  series: readonly [string, string];
}

export const PALETTES: Record<Theme, Palette> = {
  dark: {
    background: '#0d1117',
    surface: '#161b22',
    surfaceHover: '#21262d',
    surfaceActive: '#292e36',
    border: '#30363d',
    borderHover: '#484f58',
    text: '#f0f6fc',
    textMuted: '#8b949e',
    accent: '#3fb950',
    accentMuted: '#238636',
    institutional: '#456579',
    warning: '#d29922',
    danger: '#f85149',
    series: ['#58a6ff', '#3fb950'],
  },
  light: {
    background: '#ffffff',
    surface: '#f6f8fa',
    surfaceHover: '#eaeef2',
    surfaceActive: '#e2e6eb',
    border: '#d0d7de',
    borderHover: '#afb8c1',
    text: '#1f2328',
    textMuted: '#59636e',
    accent: '#1a7f37',
    accentMuted: '#2da44e',
    institutional: '#456579',
    warning: '#9a6700',
    danger: '#cf222e',
    series: ['#0969da', '#1a7f37'],
  },
};
