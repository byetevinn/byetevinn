import type { Theme } from '@byetevinn/design';
import { lucideInner } from './glyphs.js';
import { palette, svgDoc } from './svg-kit.js';

/** Discreet 14 px external-link mark shown next to company names (Lucide `external-link`, ISC). */
export function externalLinkSvg(theme: Theme): string {
  const body = `<g fill="none" stroke="${palette(theme).steel}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${lucideInner('external-link')}</g>`;
  return svgDoc({ w: 24, h: 24, title: 'external link', body });
}
