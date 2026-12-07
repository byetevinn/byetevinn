import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Theme } from '@byetevinn/design';
import { glyphInner, lucideInner } from './glyphs.js';
import type { Tech } from './techs.js';
import { SANS, esc, idPrefix, palette, svgDoc, textWidth } from './svg-kit.js';

const ROOT = resolve(import.meta.dirname, '../../..');
const DASH = resolve(ROOT, 'apps/dashboard/src/features/languages/logos');
const OWN = resolve(ROOT, 'assets/logos');

export interface LinkDef {
  id: 'linkedin' | 'github' | 'analytics';
  label: string;
  logo?: string;
}

/** The three profile links under the hero: official LinkedIn/GitHub marks and a semantic analytics glyph. */
export const LINKS: readonly LinkDef[] = [
  { id: 'linkedin', label: 'LinkedIn', logo: 'linkedin-original' },
  { id: 'github', label: 'GitHub', logo: 'github-original' },
  { id: 'analytics', label: 'Engineering Analytics' },
];

function readLogo(logo: string): string {
  const dash = logo.startsWith('dash:');
  return readFileSync(resolve(dash ? DASH : OWN, `${dash ? logo.slice(5) : logo}.svg`), 'utf8');
}

/** Official raster logos (e.g. the PostGIS logo suite GIF) are embedded unmodified as a data URI, never traced. */
function embedRaster(tech: Tech, x: number, y: number, size: number): string {
  const bytes = readFileSync(resolve(OWN, tech.logo!));
  const [w, h] = [bytes.readUInt16LE(6), bytes.readUInt16LE(8)];
  const img = `<image width="${w}" height="${h}" href="data:image/gif;base64,${bytes.toString('base64')}"/>`;
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 ${w} ${h}">${img}</svg>`;
}

/** Embeds a vendored logo as a nested `<svg>` with ids namespaced per chip (gradients/clips never collide). */
function embed(tech: Tech, x: number, y: number, size: number): string {
  if (tech.logo!.endsWith('.gif')) return embedRaster(tech, x, y, size);
  const raw = readLogo(tech.logo!);
  const vb = tech.viewBox ?? /viewBox="([^"]+)"/.exec(raw)?.[1] ?? '0 0 128 128';
  const pre = idPrefix(`${tech.id}-`);
  const inner = raw
    .replace(/<\?xml[^>]*>/g, '')
    .replace(/<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
    .replace(/<sodipodi:[^>]*\/>/g, '')
    .replace(/\s(inkscape|sodipodi):[\w-]+="[^"]*"/g, '')
    .replace(/\bid="([^"]+)"/g, `id="${pre}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${pre}$1)`)
    .replace(/(xlink:)?href="#([^"]+)"/g, `$1href="#${pre}$2"`);
  const fill = tech.brand ? ` fill="${tech.brand}"` : '';
  const rule = /<svg[^>]*\sfill-rule="evenodd"/.test(raw) ? ' fill-rule="evenodd"' : '';
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${vb}"${fill}${rule}>${inner}</svg>`;
}

/** Technology chip: white logo plate (keeps dark logos legible on dark pages) + textual label, natural size. */
export function chipSvg(tech: Tech, theme: Theme): string {
  const p = palette(theme);
  const w = 8 + 24 + 8 + textWidth(tech.label, 13) + 14;
  const plate = `<rect x="4" y="4" width="24" height="24" rx="6" fill="#ffffff"/>`;
  const mark = tech.logo
    ? embed(tech, 8, 8, 16)
    : `<svg x="8" y="8" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${p.glyph}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${lucideInner(tech.glyph!)}</svg>`;
  const body =
    `<rect x=".5" y=".5" width="${w - 1}" height="31" rx="8" fill="${p.surface}" stroke="${p.border}"/>` +
    plate +
    mark +
    `<text x="36" y="21" font-family="${SANS}" font-size="13" font-weight="500" fill="${p.text}">${esc(tech.label)}</text>`;
  return svgDoc({ w, h: 32, title: tech.label, body });
}

/** Link chip (36 px tall, bold label): the same plate language as the stack chips, a slightly stronger target. */
export function linkChipSvg(link: LinkDef, theme: Theme): string {
  const p = palette(theme);
  const w = 10 + 24 + 8 + textWidth(link.label, 14) + 6 + 14;
  const mark = link.logo
    ? embed({ id: link.id, label: link.label, group: 'devops', logo: link.logo }, 10, 10, 16)
    : `<svg x="10" y="10" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${p.glyph}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${glyphInner('profile')}</svg>`;
  const body =
    `<rect x=".75" y=".75" width="${w - 1.5}" height="34.5" rx="9" fill="${p.surface}" stroke="${p.steel}" stroke-opacity=".55" stroke-width="1.5"/>` +
    `<rect x="6" y="6" width="24" height="24" rx="6" fill="#ffffff"/>` +
    mark +
    `<text x="38" y="23" font-family="${SANS}" font-size="14" font-weight="600" fill="${p.text}">${esc(link.label)}</text>`;
  return svgDoc({ w, h: 36, title: link.label, body });
}
