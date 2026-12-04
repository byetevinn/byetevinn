import { createHash } from 'node:crypto';
import type { PublicDataset } from '@byetevinn/contracts';
import { LANGS } from '@byetevinn/i18n';
import { assertSafeSvg, prepare, type PrepareOptions } from './safety/guard.js';
import { renderAll, renderOne, svgPath, SVG_NAMES, type Rendered } from './render.js';
import type { Theme } from '@byetevinn/design';

/** Bump when a renderer, theme or layout changes: it invalidates every reused image. */
export const RENDERER_VERSION = '1';

type Facet = (d: PublicDataset) => unknown;
/**
 * What each image actually depends on (read from the renderers). Metrics, coverage, methodology,
 * sync status and design are separate facets: a status-only change must not re-render the monthly
 * chart or the banners; a banner depends on nothing in the data.
 */
const FACETS: Record<string, Facet> = {
  monthly: (d) => [d.periods, d.granularity, d.coverage, d.synthetic],
  status: (d) => [d.sync, d.coverage, d.synthetic],
  overview: (d) => ({ ...d, generatedAt: null }),
  analytics: (d) => ({ ...d, generatedAt: null }),
  banner: () => null,
  'banner-static': () => null,
};

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');
const digest = (v: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(v ?? null))
    .digest('hex');

export interface Reuse {
  /** Dataset the existing files were rendered from. */
  previous: PublicDataset;
  /** Existing files that are INTACT (the caller already verified them against their manifest). */
  files: ReadonlyMap<string, string>;
}

export interface IncrementalResult {
  items: Rendered[];
  rendered: number;
  reused: number;
}

/**
 * Renders only the images whose inputs changed. A missing or corrupt existing file is never reused
 * (repair), even when its semantic inputs are equal; a reused file is still checked by the SVG safety
 * guard. Deterministic: reused bytes equal what a full render would produce.
 */
export function renderIncremental(
  input: unknown,
  opts: PrepareOptions,
  reuse?: Reuse,
): IncrementalResult {
  const d = prepare(input, opts);
  if (!reuse) {
    const items = renderAll(input, opts);
    return { items, rendered: items.length, reused: 0 };
  }
  const items: Rendered[] = [];
  let reused = 0;
  let renderedCount = 0;
  const themes: Theme[] = ['light', 'dark'];
  for (const lang of LANGS)
    for (const theme of themes)
      for (const name of SVG_NAMES) {
        const path = svgPath(name, lang, theme);
        const facet = FACETS[name]!;
        const existing = reuse.files.get(path.replace(/^generated\//, ''));
        const same = digest(facet(d)) === digest(facet(reuse.previous));
        if (same && existing !== undefined && isSafe(existing)) {
          items.push({ path, svg: existing, hash: sha256(existing) });
          reused++;
          continue;
        }
        items.push(renderOne(d, name, lang, theme));
        renderedCount++;
      }
  return { items, rendered: renderedCount, reused };
}

function isSafe(svg: string): boolean {
  try {
    assertSafeSvg(svg);
    return true;
  } catch {
    return false;
  }
}
