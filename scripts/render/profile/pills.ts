import { flag } from './flags.js';
import { SANS, esc, idPrefix, palette, svgDoc, textWidth, type Lang } from './svg-kit.js';
import type { Theme } from '@byetevinn/design';

export const LANG_LABEL: Record<Lang, string> = { en: 'English', 'pt-BR': 'Português (BR)' };
const FLAG: Record<Lang, 'us' | 'br'> = { en: 'us', 'pt-BR': 'br' };

/**
 * Language switch pill: flag (22x16) + textual label. The ACTIVE state is also shown by a check mark,
 * bold weight, a filled tint and a bottom bar, never by colour alone. Natural size, no scaling.
 */
export function langPill(lang: Lang, active: boolean, theme: Theme): string {
  const p = palette(theme);
  const label = LANG_LABEL[lang];
  const tw = textWidth(label, 14) + (active ? 6 : 0);
  const w = 14 + 22 + 8 + tw + (active ? 24 : 0) + 14;
  const h = 36;
  const id = idPrefix(`f${lang}${active}${theme}`);
  const frame = active
    ? `<rect x=".75" y=".75" width="${w - 1.5}" height="${h - 1.5}" rx="8" fill="${p.signature}" fill-opacity=".14" stroke="${p.signature}" stroke-width="1.5"/>` +
      `<rect x="14" y="${h - 5}" width="${w - 28}" height="3" rx="1.5" fill="${p.signature}"/>` +
      `<path d="M${w - 30} ${h / 2 - 1} l4 4 l8 -8" fill="none" stroke="${p.signature}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="8" fill="none" stroke="${p.border}"/>`;
  const body =
    frame +
    flag(FLAG[lang], 14, 10, 22, 16, id) +
    `<text x="44" y="23" font-family="${SANS}" font-size="14" font-weight="${active ? 700 : 500}" fill="${active ? p.text : p.textMuted}">${esc(label)}</text>`;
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
