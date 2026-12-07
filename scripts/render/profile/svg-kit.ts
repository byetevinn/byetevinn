import { FONT, PREMIUM, type PremiumPalette, type Theme } from '@byetevinn/design';
import { escapeXml } from '@byetevinn/privacy';

export const THEMES = ['light', 'dark'] as const satisfies readonly Theme[];
export const LANGS = ['en', 'pt-BR'] as const;
export type Lang = (typeof LANGS)[number];

export const palette = (t: Theme): PremiumPalette => PREMIUM[t];
export const SANS = FONT.sans.replaceAll('"', "'");
export const MONO = FONT.mono.replaceAll('"', "'");
export const esc = escapeXml;

/** Rough text advance (no font metrics offline); callers add slack so labels never clip. */
export const textWidth = (s: string, size: number, mono = false): number =>
  Math.ceil([...s].length * size * (mono ? 0.6 : 0.56));

interface Doc {
  w: number;
  h: number;
  title: string;
  desc?: string;
  body: string;
}

/** Accessible, script-free SVG document (`role=img`, `<title>`, `<desc>`, no external references). */
export function svgDoc({ w, h, title, desc, body }: Doc): string {
  const d = desc ? `<desc id="d">${esc(desc)}</desc>` : '';
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="t${desc ? ' d' : ''}">` +
    `<title id="t">${esc(title)}</title>${d}${body}</svg>\n`
  );
}

/** Stable CSS-id prefix so inline fragments of one document never collide. */
export const idPrefix = (s: string): string => s.replace(/[^a-zA-Z0-9]/g, '');
