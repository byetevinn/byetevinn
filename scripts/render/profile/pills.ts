import { flag } from './flags.js';
import { SANS, esc, idPrefix, palette, svgDoc, textWidth, type Lang } from './svg-kit.js';
import type { Theme } from '@byetevinn/design';

export const LANG_LABEL: Record<Lang, string> = { en: 'English', 'pt-BR': 'Português (BR)' };
const FLAG: Record<Lang, 'us' | 'br'> = { en: 'us', 'pt-BR': 'br' };

/** Which half of the segmented control a pill is: only the outer corners are rounded. */
export type Seg = 'left' | 'right';
const R = 10;

/** Rounded rectangle with the radius applied only to the outer side of the segment (path, no CSS). */
function segPath(w: number, h: number, seg: Seg, inset: number): string {
  const [x0, y0, x1, y1] = [inset, inset, w - inset, h - inset];
  const r = R - inset;
  return seg === 'left'
    ? `M${x1} ${y0}H${x0 + r}A${r} ${r} 0 0 0 ${x0} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 0 ${x0 + r} ${y1}H${x1}Z`
    : `M${x0} ${y0}H${x1 - r}A${r} ${r} 0 0 1 ${x1} ${y0 + r}V${y1 - r}A${r} ${r} 0 0 1 ${x1 - r} ${y1}H${x0}Z`;
}

/**
 * One half of the language segmented control (40 px tall, 14 px label): flag + textual label. The ACTIVE segment is
 * also marked by a check mark, bold weight, a filled tint and a bottom bar, never by colour alone.
 */
export function langPill(lang: Lang, active: boolean, theme: Theme, seg: Seg): string {
  const p = palette(theme);
  const label = LANG_LABEL[lang];
  const tw = Math.ceil([...label].length * 14 * 0.53); // tighter than textWidth: both segments must fit 288 px
  const w = 11 + 22 + 8 + tw + (active ? 23 : 0) + 11;
  const h = 40;
  const id = idPrefix(`f${lang}${active}${theme}`);
  const frame = active
    ? `<path d="${segPath(w, h, seg, 0.75)}" fill="${p.signature}" fill-opacity=".16" stroke="${p.signature}" stroke-width="1.5"/>` +
      `<rect x="11" y="${h - 6}" width="${w - 22}" height="3" rx="1.5" fill="${p.signature}"/>` +
      `<path d="M${w - 28} ${h / 2 - 1} l4 4 l8 -8" fill="none" stroke="${p.signature}" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<path d="${segPath(w, h, seg, 0.5)}" fill="${p.surface}" stroke="${p.border}"/>`;
  const body =
    frame +
    flag(FLAG[lang], 11, 12, 22, 16, id) +
    `<text x="41" y="25" font-family="${SANS}" font-size="14" font-weight="${active ? 700 : 500}" fill="${active ? p.text : p.textMuted}">${esc(label)}</text>`;
  return svgDoc({
    w,
    h,
    title: active ? `${label} (current language)` : `${label} (switch language)`,
    body,
  });
}

export type CtaKind = 'primary' | 'secondary';

/** Call-to-action pill with an arrow drawn as a path (no glyph-font dependency). */
export function ctaPill(kind: CtaKind, label: string, theme: Theme): string {
  const p = palette(theme);
  const w = 20 + textWidth(label, 14) + 36;
  const h = 40;
  const onFill = theme === 'dark' ? p.background : '#ffffff';
  const fg = kind === 'primary' ? onFill : p.signature;
  const frame =
    kind === 'primary'
      ? `<rect width="${w}" height="${h}" rx="8" fill="${p.signature}"/>`
      : `<rect x=".75" y=".75" width="${w - 1.5}" height="${h - 1.5}" rx="8" fill="none" stroke="${p.signature}" stroke-width="1.5"/>`;
  const body =
    frame +
    `<text x="20" y="25" font-family="${SANS}" font-size="14" font-weight="600" fill="${fg}">${esc(label)}</text>` +
    `<path d="M${w - 30} 20 h12 m-5 -5 l5 5 l-5 5" fill="none" stroke="${fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  return svgDoc({ w, h, title: label, body });
}
