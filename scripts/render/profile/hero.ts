import type { Theme } from '@byetevinn/design';
import { MONO, SANS, esc, palette, svgDoc, type Lang } from './svg-kit.js';

import { HERO_ALT } from './hero-alt.js';

const W = 1200;
const H = 280;

const COPY: Record<Lang, { eyebrow: string; role: string; compact: string[]; alt: string }> = {
  en: {
    eyebrow: 'ENGINEERING PROFILE',
    role: 'Software Engineer & Tech Entrepreneur',
    compact: ['Software Engineer & Tech Entrepreneur'],
    alt: HERO_ALT.en,
  },
  'pt-BR': {
    eyebrow: 'PERFIL DE ENGENHARIA',
    role: 'Engenheiro de Software e Empreendedor de Tecnologia',
    compact: ['Engenheiro de Software e', 'Empreendedor de Tecnologia'],
    alt: HERO_ALT['pt-BR'],
  },
};

/** Deformed concentric contours (a nod to GIS) centred on the right; deterministic, no randomness. */
function contours(stroke: string): string {
  const cx = 960;
  const cy = 140;
  return Array.from({ length: 9 }, (_, i) => {
    const r = 34 + i * 30;
    const pts = Array.from({ length: 72 }, (_, k) => {
      const a = (k / 72) * Math.PI * 2;
      const wob = 1 + 0.07 * Math.sin(3 * a + i * 0.7) + 0.04 * Math.cos(5 * a - i);
      return `${(cx + Math.cos(a) * r * 1.35 * wob).toFixed(1)},${(cy + Math.sin(a) * r * wob).toFixed(1)}`;
    });
    return `<polygon points="${pts.join(' ')}" fill="none" stroke="${stroke}" stroke-opacity="${(0.75 - i * 0.06).toFixed(2)}"/>`;
  }).join('');
}

/** Connected-systems motif: a few nodes joined by thin lines over the contours. */
function network(line: string, node: string): string {
  const pts = [
    [870, 96],
    [960, 150],
    [1060, 112],
    [1010, 206],
    [900, 214],
  ] as const;
  const links = [
    [0, 1],
    [1, 2],
    [1, 3],
    [3, 4],
    [1, 4],
  ] as const;
  return (
    links
      .map(
        ([a, b]) =>
          `<line x1="${pts[a][0]}" y1="${pts[a][1]}" x2="${pts[b][0]}" y2="${pts[b][1]}" stroke="${line}" stroke-width="1.5"/>`,
      )
      .join('') +
    pts
      .map(
        ([x, y], i) =>
          `<circle cx="${x}" cy="${y}" r="${i === 1 ? 7 : 5}" fill="${i === 1 ? node : line}"/>`,
      )
      .join('')
  );
}

export function heroSvg(lang: Lang, theme: Theme): string {
  const p = palette(theme);
  const body =
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.surface}"/><stop offset="1" stop-color="${p.background}"/></linearGradient></defs>` +
    `<rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="12" fill="url(#g)" stroke="${p.border}"/>` +
    contours(p.institutional) +
    network(p.steel, p.signature) +
    `<text x="64" y="72" font-family="${MONO}" font-size="16" letter-spacing="3" fill="${p.steel}">${esc(COPY[lang].eyebrow)}</text>` +
    `<text x="62" y="148" font-family="${SANS}" font-size="76" font-weight="700" letter-spacing="-1.5" fill="${p.text}">Stevan Padilha</text>` +
    `<text x="64" y="192" font-family="${SANS}" font-size="28" fill="${p.textMuted}">${esc(COPY[lang].role)}</text>` +
    `<rect x="64" y="222" width="56" height="3" rx="1.5" fill="${p.signature}"/>` +
    `<text x="64" y="256" font-family="${MONO}" font-size="22" fill="${p.signature}">Build. Ship. Repeat.</text>`;
  return svgDoc({ w: W, h: H, title: COPY[lang].alt, body });
}

const STRIP: Record<Lang, { cmd: string; note: string; alt: string }> = {
  en: {
    cmd: 'status --scope public-sources',
    note: 'UTC stored · America/Sao_Paulo displayed · unavailable is never zero',
    alt: 'Engineering analytics command header: scope public sources; UTC stored, America/Sao_Paulo displayed; unavailable is never shown as zero.',
  },
  'pt-BR': {
    cmd: 'status --scope public-sources',
    note: 'UTC armazenado · America/Sao_Paulo exibido · indisponível nunca é zero',
    alt: 'Cabeçalho de comando do analytics de engenharia: escopo fontes públicas; UTC armazenado, America/Sao_Paulo exibido; indisponível nunca aparece como zero.',
  },
};

/** Command Center header for the analytics READMEs: a quiet terminal strip, static (no animation). */
export function stripSvg(lang: Lang, theme: Theme): string {
  const p = palette(theme);
  const c = STRIP[lang];
  const body =
    `<rect x=".5" y=".5" width="${W - 1}" height="139" rx="12" fill="${p.surface}" stroke="${p.border}"/>` +
    `<rect x="24" y="22" width="3" height="96" rx="1.5" fill="${p.signature}"/>` +
    `<text x="48" y="62" font-family="${MONO}" font-size="30" fill="${p.signature}">byetevinn@analytics:~$ <tspan fill="${p.text}">${esc(c.cmd)}</tspan></text>` +
    `<text x="48" y="106" font-family="${MONO}" font-size="24" fill="${p.textMuted}">${esc(c.note)}</text>`;
  return svgDoc({ w: W, h: 140, title: c.alt, body });
}

/** Phone variant (600x240, selected by `max-width: 600px`): larger type relative to the image, fewer ornaments. */
export function heroCompactSvg(lang: Lang, theme: Theme): string {
  const p = palette(theme);
  const lines = COPY[lang].compact;
  const extra = (lines.length - 1) * 26;
  const body =
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.surface}"/><stop offset="1" stop-color="${p.background}"/></linearGradient></defs>` +
    `<rect x=".5" y=".5" width="599" height="239" rx="12" fill="url(#g)" stroke="${p.border}"/>` +
    `<g transform="translate(-620 -10) scale(1)" opacity=".55">${contours(p.institutional)}</g>` +
    `<text x="28" y="${48 - extra / 2}" font-family="${MONO}" font-size="13" letter-spacing="2.5" fill="${p.steel}">${esc(COPY[lang].eyebrow)}</text>` +
    `<text x="27" y="${106 - extra / 2}" font-family="${SANS}" font-size="50" font-weight="700" letter-spacing="-1" fill="${p.text}">Stevan Padilha</text>` +
    lines
      .map(
        (l, i) =>
          `<text x="28" y="${144 - extra / 2 + i * 26}" font-family="${SANS}" font-size="21" fill="${p.textMuted}">${esc(l)}</text>`,
      )
      .join('') +
    `<rect x="28" y="${170 + extra / 2}" width="48" height="3" rx="1.5" fill="${p.signature}"/>` +
    `<text x="28" y="${208 + extra / 2}" font-family="${MONO}" font-size="21" fill="${p.signature}">Build. Ship. Repeat.</text>`;
  return svgDoc({ w: 600, h: 240, title: COPY[lang].alt, body });
}
