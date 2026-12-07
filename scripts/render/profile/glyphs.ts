import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ICONS = resolve(
  import.meta.dirname,
  '../../../apps/dashboard/node_modules/lucide-react/dist/esm/icons',
);

type Node = [string, Record<string, string>];

/** Reads the icon geometry of a Lucide icon (ISC) already installed for the dashboard; no new dependency. */
function iconNodes(name: string): Node[] {
  const src = readFileSync(resolve(ICONS, `${name}.js`), 'utf8');
  const m = /const __iconNode = (\[[\s\S]*?\]);\nconst /.exec(src);
  if (!m) throw new Error(`lucide icon not parsable: ${name}`);
  return new Function(`return ${m[1]}`)() as Node[];
}

export const GLYPHS = {
  architecture: 'network',
  fullstack: 'layers',
  ai: 'brain-circuit',
  gis: 'map',
  devops: 'workflow',
  toolkit: 'wrench',
  profile: 'activity',
  data: 'database',
  product: 'rocket',
  globe: 'globe',
  sparkles: 'sparkles',
  plug: 'plug',
  component: 'component',
  terminal: 'terminal',
} as const;
export type GlyphName = keyof typeof GLYPHS;
/** Semantic icons used only inside technology chips (not published as standalone assets). */
export const CHIP_ONLY_GLYPHS = ['globe', 'sparkles', 'plug', 'component', 'terminal'] as const;
export type ChipGlyph = 'data' | (typeof CHIP_ONLY_GLYPHS)[number];

/** One-colour 24x24 stroke glyph (mid teal, >= 3:1 on every surface of both themes). */
export function glyphSvg(name: GlyphName, stroke: string, label: string): string {
  const inner = iconNodes(GLYPHS[name])
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .filter(([k]) => k !== 'key')
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" role="img" aria-label="${label}" ` +
    `fill="none" stroke="${stroke}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>\n`
  );
}

/** Same geometry as inline markup for composing other SVGs. */
export function glyphInner(name: GlyphName): string {
  return iconNodes(GLYPHS[name])
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .filter(([k]) => k !== 'key')
          .map(([k, v]) => `${k}="${v}"`)
          .join(' ')}/>`,
    )
    .join('');
}
