/**
 * Offline generator (never run at build or runtime): copies the SVG subset used by the Languages area
 * from Devicon, pinned by tag, sanitizes it and writes the versioned manifest.
 *   pnpm exec tsx scripts/diagnostics/sync-language-logos.ts
 * Logos stay the original coloured artwork; trademarks belong to their owners (see manifest notes).
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEVICON_TAG = 'v2.18.0';
const OUT = resolve(import.meta.dirname, '../../apps/dashboard/src/features/languages/logos');

/** GitHub Linguist canonical name → Devicon icon and Linguist aliases/extensions-free names. */
const MAP: Array<{ name: string; icon: string; variant?: string; aliases?: string[] }> = [
  { name: 'TypeScript', icon: 'typescript', aliases: ['ts'] },
  { name: 'JavaScript', icon: 'javascript', aliases: ['js', 'node'] },
  { name: 'Python', icon: 'python', aliases: ['py', 'python3'] },
  { name: 'CSS', icon: 'css3' },
  { name: 'HTML', icon: 'html5', aliases: ['xhtml'] },
  { name: 'Bash', icon: 'bash' },
  { name: 'PowerShell', icon: 'powershell', aliases: ['posh', 'pwsh'] },
  { name: 'Go', icon: 'go', aliases: ['golang'] },
  { name: 'Rust', icon: 'rust' },
  { name: 'Java', icon: 'java' },
  { name: 'Kotlin', icon: 'kotlin' },
  { name: 'Swift', icon: 'swift' },
  { name: 'C', icon: 'c' },
  { name: 'C++', icon: 'cplusplus', aliases: ['cpp'] },
  { name: 'C#', icon: 'csharp', aliases: ['cs', 'csharp'] },
  { name: 'Ruby', icon: 'ruby', aliases: ['rb'] },
  { name: 'PHP', icon: 'php' },
  { name: 'Dart', icon: 'dart' },
  { name: 'Scala', icon: 'scala' },
  { name: 'Elixir', icon: 'elixir' },
  { name: 'Erlang', icon: 'erlang' },
  { name: 'Haskell', icon: 'haskell' },
  { name: 'Lua', icon: 'lua' },
  { name: 'Perl', icon: 'perl' },
  { name: 'R', icon: 'r' },
  { name: 'Julia', icon: 'julia' },
  { name: 'Clojure', icon: 'clojure' },
  { name: 'Groovy', icon: 'groovy' },
  { name: 'Vim Script', icon: 'vim', aliases: ['vim', 'viml', 'vimscript', 'nvim'] },
  { name: 'Dockerfile', icon: 'docker', aliases: ['docker'] },
  { name: 'CMake', icon: 'cmake' },
  { name: 'Gradle', icon: 'gradle' },
  { name: 'SCSS', icon: 'sass', aliases: ['sass'] },
  { name: 'PostCSS', icon: 'postcss' },
  { name: 'Stylus', icon: 'stylus' },
  { name: 'Svelte', icon: 'svelte' },
  { name: 'Astro', icon: 'astro' },
  { name: 'Markdown', icon: 'markdown', aliases: ['md', 'pandoc'] },
  { name: 'JSON', icon: 'json' },
  { name: 'YAML', icon: 'yaml', aliases: ['yml'] },
  { name: 'TOML', icon: 'toml' },
  { name: 'XML', icon: 'xml' },
  { name: 'Jupyter Notebook', icon: 'jupyter', aliases: ['ipython notebook', 'jupyter'] },
  { name: 'Nix', icon: 'nixos', aliases: ['nixos'] },
  { name: 'OCaml', icon: 'ocaml' },
  { name: 'F#', icon: 'fsharp', aliases: ['fsharp'] },
  { name: 'Zig', icon: 'zig' },
  { name: 'Nim', icon: 'nim' },
  { name: 'Crystal', icon: 'crystal' },
  { name: 'Elm', icon: 'elm' },
  { name: 'CoffeeScript', icon: 'coffeescript', aliases: ['coffee'] },
  { name: 'Solidity', icon: 'solidity' },
  { name: 'HCL', icon: 'terraform', aliases: ['terraform'] },
  { name: 'TeX', icon: 'latex', aliases: ['latex'] },
  { name: 'Fortran', icon: 'fortran' },
  { name: 'MATLAB', icon: 'matlab' },
  { name: 'Pug', icon: 'pug', aliases: ['jade'] },
  { name: 'Handlebars', icon: 'handlebars', aliases: ['hbs', 'htmlbars'] },
  { name: 'Gleam', icon: 'gleam' },
  { name: 'Racket', icon: 'racket' },
  { name: 'Prolog', icon: 'prolog' },
  { name: 'COBOL', icon: 'cobol' },
  { name: 'APL', icon: 'apl' },
  { name: 'Haxe', icon: 'haxe' },
  { name: 'WebAssembly', icon: 'wasm', aliases: ['wasm', 'wat'] },
  { name: 'Ansible', icon: 'ansible' },
  { name: 'Vue', icon: 'vuejs', aliases: ['vue.js', 'vuejs'] },
  // Devicon only ships a coloured `plain` variant (fill embedded) for these; geometry stays unmodified.
  { name: 'GraphQL', icon: 'graphql', variant: 'plain', aliases: ['gql'] },
  { name: 'Objective-C', icon: 'objectivec', variant: 'plain', aliases: ['objc', 'objectivec'] },
  { name: 'Less', icon: 'less', variant: 'plain-wordmark', aliases: ['less-css'] },
];

const FORBIDDEN =
  /<script|<foreignObject|<image|\son[a-z]+\s*=|javascript:|(?:xlink:)?href\s*=\s*["']https?:|@import|url\(\s*["']?https?:/i;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/\+/g, 'p')
    .replace(/#/g, 'sharp')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const base = `https://raw.githubusercontent.com/devicons/devicon/${DEVICON_TAG}/icons`;
  const entries = [];
  const gaps: string[] = [];
  for (const m of MAP) {
    const file = `${m.icon}/${m.icon}-${m.variant ?? 'original'}.svg`;
    const res = await fetch(`${base}/${file}`);
    if (!res.ok) {
      gaps.push(`${m.name} (${res.status})`);
      continue;
    }
    const svg = (await res.text()).trim();
    if (FORBIDDEN.test(svg) || !svg.startsWith('<svg')) {
      gaps.push(`${m.name} (rejected by sanitizer)`);
      continue;
    }
    const id = slug(m.name);
    writeFileSync(resolve(OUT, `${id}.svg`), `${svg}\n`);
    entries.push({
      id,
      name: m.name,
      aliases: m.aliases ?? [],
      file: `${id}.svg`,
      source: `devicon/${file}`,
      sha256: createHash('sha256').update(`${svg}\n`).digest('hex'),
    });
  }
  const manifest = {
    source: 'https://github.com/devicons/devicon',
    version: DEVICON_TAG,
    license: 'MIT (Devicon, © 2015 konpa)',
    notes:
      'Original coloured variants copied unmodified. Logos are trademarks of their respective owners; Devicon is a third-party reproduction, not an official asset of each language.',
    entries,
  };
  writeFileSync(resolve(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`logos: ${entries.length}; gaps: ${gaps.join(', ') || 'none'}`);
}

await main();
