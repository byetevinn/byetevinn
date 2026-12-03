import { t, type Lang } from '@byetevinn/i18n';
import { n, svgClose, svgOpen, text } from '../layout/primitives.js';
import type { Ctx } from '../themes/theme.js';

/** Fixed node layout (abstract connected systems / agents over a faint geospatial grid). */
const NODES: Array<[number, number]> = [
  [640, 70],
  [760, 130],
  [880, 60],
  [1000, 140],
  [1100, 80],
  [820, 200],
  [960, 220],
  [1080, 200],
  [700, 190],
];
const LINKS: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [1, 5],
  [5, 6],
  [6, 7],
  [3, 6],
  [0, 8],
  [8, 5],
];

/**
 * Discreet banner. The static variant has no motion at all (the safe fallback). The animated variant
 * only pulses node opacity slowly and disables the animation under `prefers-reduced-motion`; whether
 * GitHub plays it is not assumed, which is why the static variant always exists.
 */
export function renderBanner(lang: Lang, c: Ctx, animated: boolean): string {
  const W = 1200;
  const H = 260;
  const css = animated
    ? '@keyframes pulse{0%,100%{opacity:.45}50%{opacity:1}}.node{animation:pulse 6s ease-in-out infinite}.node:nth-child(2n){animation-delay:2s}@media (prefers-reduced-motion:reduce){.node{animation:none;opacity:.8}}'
    : '';
  let out = svgOpen(
    W,
    H,
    `Stevan Padilha — ${t(lang, 'banner.tagline')}`,
    t(lang, 'svg.banner.alt'),
    c,
    'bn',
    css,
  );
  out += `<g stroke="${c.p.border}" stroke-width="1" opacity=".5">`;
  for (let x = 0; x <= W; x += 60) out += `<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`;
  for (let y = 0; y <= H; y += 60) out += `<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`;
  out += '</g>';
  out += `<g stroke="${c.p.institutional}" stroke-width="1.5" fill="none">`;
  for (const [a, b] of LINKS)
    out += `<line x1="${NODES[a]![0]}" y1="${NODES[a]![1]}" x2="${NODES[b]![0]}" y2="${NODES[b]![1]}"/>`;
  out += '</g><g>';
  NODES.forEach(([x, y], i) => {
    out += `<circle class="node" cx="${n(x)}" cy="${n(y)}" r="${i % 3 === 0 ? 6 : 4}" fill="${i % 3 === 0 ? c.p.accent : c.p.institutional}"${animated ? '' : ' opacity=".85"'}/>`;
  });
  out += '</g>';
  out += text(64, 112, 'Stevan Padilha', c, { size: 40, weight: 700 });
  out += text(64, 148, t(lang, 'banner.tagline'), c, { size: 18, muted: true });
  out += text(64, 196, t(lang, 'banner.slogan'), c, { size: 16, weight: 600, fill: c.p.accent });
  return out + svgClose;
}
