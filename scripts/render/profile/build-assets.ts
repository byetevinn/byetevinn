import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { chipSvg, linkChipSvg, LINKS } from './chips.js';
import { TECHS } from './techs.js';
import { GLYPHS, glyphSvg, type GlyphName } from './glyphs.js';
import { heroCompactSvg, heroSvg, stripSvg } from './hero.js';
import { ctaPill, langPill } from './pills.js';
import { externalLinkSvg } from './icons.js';
import { LANGS, THEMES, palette } from './svg-kit.js';
import { CTA_LABEL } from './content.js';

export const OUT = resolve(import.meta.dirname, '../../..');

function put(rel: string, text: string): void {
  const f = resolve(OUT, 'assets', rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, text, 'utf8');
}

/** Writes every identity asset. Deterministic: same input, same bytes. */
export function buildAssets(): number {
  let n = 0;
  const w = (rel: string, text: string) => (put(rel, text), n++);
  for (const t of THEMES) {
    for (const l of LANGS) {
      w(`hero/hero.${l}.${t}.svg`, heroSvg(l, t));
      w(`hero/hero-compact.${l}.${t}.svg`, heroCompactSvg(l, t));
      w(`strip/analytics-strip.${l}.${t}.svg`, stripSvg(l, t));
      for (const a of [true, false])
        w(
          `lang/lang-${l}-${a ? 'active' : 'idle'}.${t}.svg`,
          langPill(l, a, t, l === 'en' ? 'left' : 'right'),
        );
      w(`cta/dashboard.${l}.${t}.svg`, ctaPill('primary', CTA_LABEL[l].dashboard, t));
    }
    w(`icons/external-link.${t}.svg`, externalLinkSvg(t));
    for (const link of LINKS) w(`links/${link.id}.${t}.svg`, linkChipSvg(link, t));
    for (const tech of TECHS) w(`chips/${tech.id}.${t}.svg`, chipSvg(tech, t));
  }
  for (const g of Object.keys(GLYPHS) as GlyphName[])
    w(`glyphs/${g}.svg`, glyphSvg(g, palette('dark').glyph, g));
  return n;
}
