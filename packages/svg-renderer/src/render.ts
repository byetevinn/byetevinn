import { createHash } from 'node:crypto';
import type { PublicDataset } from '@byetevinn/contracts';
import type { Theme } from '@byetevinn/design';
import { LANGS, type Lang } from '@byetevinn/i18n';
import { assertSafeSvg, prepare, type PrepareOptions } from './safety/guard.js';
import { ctxOf, type Ctx } from './themes/theme.js';
import { renderAnalytics } from './renderers/analytics.js';
import { renderBanner } from './renderers/banner.js';
import { renderMonthly } from './renderers/monthly.js';
import { renderOverview } from './renderers/overview.js';
import { renderStatus } from './renderers/status.js';

export interface Rendered {
  /** Stable path inside the future `generated` branch (not published by this package). */
  path: string;
  svg: string;
  hash: string;
}

const THEMES: readonly Theme[] = ['light', 'dark'];
const DATA_RENDERERS: Record<string, (d: PublicDataset, lang: Lang, c: Ctx) => string> = {
  overview: renderOverview,
  monthly: renderMonthly,
  analytics: renderAnalytics,
  status: renderStatus,
};

export const svgPath = (name: string, lang: Lang, theme: Theme): string =>
  `generated/svg/${name}.${lang}.${theme}.svg`;
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

/**
 * Renders every SVG (4 data views x 2 languages x 2 themes, plus the static and animated banner)
 * from an approved dataset — or from a fixture, only with `preview: true`. The input is validated
 * against the contract and scanned at this boundary and every output passes the SVG safety guard.
 * Deterministic: the same input always yields byte-identical files.
 */
export const SVG_NAMES = [...Object.keys(DATA_RENDERERS), 'banner', 'banner-static'] as const;

/** One image from an already validated dataset (the unit of selective rendering). */
export function renderOne(d: PublicDataset, name: string, lang: Lang, theme: Theme): Rendered {
  const c = ctxOf(theme);
  const fn = DATA_RENDERERS[name];
  const svg = fn ? fn(d, lang, c) : renderBanner(lang, c, name === 'banner'); // `banner` animated, `banner-static` not
  const safe = assertSafeSvg(svg);
  return { path: svgPath(name, lang, theme), svg: safe, hash: sha(safe) };
}

export function renderAll(input: unknown, opts: PrepareOptions): Rendered[] {
  const d = prepare(input, opts);
  const out: Rendered[] = [];
  for (const lang of LANGS)
    for (const theme of THEMES)
      for (const name of SVG_NAMES) out.push(renderOne(d, name, lang, theme));
  return out;
}

/** Selective generation: only files whose content hash changed are returned for writing. */
export function renderSelective(
  input: unknown,
  opts: PrepareOptions,
  previous: Record<string, string>,
): { changed: Rendered[]; unchanged: string[] } {
  const all = renderAll(input, opts);
  return {
    changed: all.filter((r) => previous[r.path] !== r.hash),
    unchanged: all.filter((r) => previous[r.path] === r.hash).map((r) => r.path),
  };
}
