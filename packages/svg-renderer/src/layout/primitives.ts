import { escapeXml } from '@byetevinn/privacy';
import { FONT, getMetricVisual, RADIUS } from '@byetevinn/design';
import type { Ctx } from '../themes/theme.js';

export const e = escapeXml;
/** Numbers in attributes: always finite, two decimals at most. */
export const n = (v: number): string =>
  Number.isFinite(v) ? String(Math.round(v * 100) / 100) : '0';

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

export function svgOpen(
  w: number,
  h: number,
  titleText: string,
  desc: string,
  c: Ctx,
  id: string,
  extraCss = '',
): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-labelledby="${id}-t ${id}-d" preserveAspectRatio="xMidYMid meet">` +
    `<title id="${id}-t">${e(titleText)}</title><desc id="${id}-d">${e(desc)}</desc>` +
    `<style>text{font-family:${FONT.sans.replace(/'/g, '')};font-variant-numeric:tabular-nums}${extraCss}</style>` +
    `<rect width="${w}" height="${h}" rx="${RADIUS.lg}" fill="${c.p.background}"/>`
  );
}

export function card(x: number, y: number, w: number, h: number, c: Ctx): string {
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${RADIUS.md}" fill="${c.p.surface}" stroke="${c.p.border}"/>`;
}

export function metricSvgIcon(id: string, x: number, y: number, size: number, c: Ctx): string {
  const { svgPaths, color } = getMetricVisual(id);
  const scale = size / 24;
  const stroke = color[c.theme];
  const paths = svgPaths
    .map(
      (d) =>
        `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>`,
    )
    .join('');
  return `<g transform="translate(${n(x)},${n(y)}) scale(${n(scale)})">${paths}</g>`;
}

export function text(
  x: number,
  y: number,
  s: string,
  c: Ctx,
  o: {
    size?: number;
    weight?: number;
    muted?: boolean;
    anchor?: 'start' | 'middle' | 'end';
    fill?: string;
  } = {},
): string {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${o.size ?? 13}" font-weight="${o.weight ?? 400}" fill="${o.fill ?? (o.muted ? c.p.textMuted : c.p.text)}" text-anchor="${o.anchor ?? 'start'}">${e(s)}</text>`;
}

export const svgClose = '</svg>';
