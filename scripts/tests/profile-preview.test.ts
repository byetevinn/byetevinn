import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyticsReadme, profileReadme } from '../render/profile/readmes.js';
import { chipSvg, linkChipSvg, LINKS } from '../render/profile/chips.js';
import { TECHS } from '../render/profile/techs.js';
import { createHash } from 'node:crypto';
import { heroSvg } from '../render/profile/hero.js';
import { langPill } from '../render/profile/pills.js';

const PROFILE = resolve(import.meta.dirname, '..', '..');
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const READMES = [
  'README.md',
  'README.pt-BR.md',
  'analytics/README.md',
  'analytics/README.pt-BR.md',
];

describe('Engineering Premium preview: generated files are in sync and deterministic', () => {
  it('committed READMEs equal the generator output', () => {
    const want = [
      profileReadme('en'),
      profileReadme('pt-BR'),
      analyticsReadme('en'),
      analyticsReadme('pt-BR'),
    ];
    READMES.forEach((f, i) => expect(readFileSync(join(PROFILE, f), 'utf8'), f).toBe(want[i]));
  });
  it('SVG generators are pure (same input, same bytes)', () => {
    expect(heroSvg('en', 'dark')).toBe(heroSvg('en', 'dark'));
    expect(chipSvg(TECHS[0]!, 'light')).toBe(chipSvg(TECHS[0]!, 'light'));
  });
});

describe('assets are safe and self-contained', () => {
  const svgs = walk(join(PROFILE, 'assets')).filter((f) => f.endsWith('.svg'));
  it('no script, foreignObject, event handler or external reference in any generated or vendored SVG', () => {
    expect(svgs.length).toBeGreaterThan(80);
    for (const f of svgs)
      expect(readFileSync(f, 'utf8'), f).not.toMatch(
        /<script|foreignObject|\son\w+=|javascript:|xlink:href="http|href="https?:|url\(https?:/i,
      );
  });
  it('generated SVGs expose an accessible title; every vendored logo has provenance and a hash', () => {
    for (const f of svgs.filter((x) => !x.includes('/logos/')))
      expect(readFileSync(f, 'utf8'), f).toMatch(/<title id="t">|aria-label=/);
    const manifest = JSON.parse(
      readFileSync(join(PROFILE, 'assets/logos/manifest.json'), 'utf8'),
    ) as { entries: { file: string; source: string; sha256: string }[] };
    const files = readdirSync(join(PROFILE, 'assets/logos')).filter((n) => /\.(svg|gif)$/.test(n));
    expect(manifest.entries.map((e) => e.file).sort()).toEqual(files.sort());
    for (const e of manifest.entries) expect(e.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it('flags are local and the active language is marked by more than colour (check mark, bold, label)', () => {
    const active = langPill('pt-BR', true, 'dark', 'right');
    expect(active).toContain('Português (BR)');
    expect(active).toContain('font-weight="700"');
    expect(active).toContain('current language');
    expect(langPill('pt-BR', false, 'dark', 'right')).toContain('switch language');
  });
  it('link chips keep the label as text', () => {
    for (const l of LINKS) expect(linkChipSvg(l, 'light')).toContain(`>${l.label}</text>`);
  });
});

describe('profile README structure', () => {
  const links = (md: string) => [...md.matchAll(/<a href="([^"]+)"><picture>/g)].map((m) => m[1]);
  it.each([
    ['en', 'README.md', 'README.pt-BR.md'],
    ['pt-BR', 'README.pt-BR.md', 'README.md'],
  ])(
    '%s: language switch first, hero, then exactly three profile links before the focus areas',
    (lang, file, other) => {
      const md = readFileSync(join(PROFILE, file), 'utf8');
      expect(links(md)[0]).toBe(other);
      const hero = md.indexOf('assets/hero/');
      const row = md.indexOf('assets/links/linkedin');
      const focus = md.indexOf('assets/glyphs/architecture');
      expect(hero).toBeGreaterThan(0);
      expect(row).toBeGreaterThan(hero);
      expect(focus).toBeGreaterThan(row);
      expect(links(md).slice(1, 4)).toEqual([
        'https://www.linkedin.com/in/stevansantos/',
        'https://github.com/byetevinn',
        `https://byetevinn.github.io/byetevinn/?lang=${lang}`,
      ]);
      expect(md).not.toMatch(/instagram|whatsapp|mailto:|@gmail|portfolio-stevan/i);
    },
  );
  it('analytics READMEs switch to their own equivalent and link back to the profile of the same language', () => {
    const en = readFileSync(join(PROFILE, 'analytics/README.md'), 'utf8');
    const pt = readFileSync(join(PROFILE, 'analytics/README.pt-BR.md'), 'utf8');
    expect(en).toContain('<a href="README.pt-BR.md">');
    expect(pt).toContain('<a href="README.md">');
    expect(en).toContain('](../README.md)');
    expect(pt).toContain('](../README.pt-BR.md)');
  });
  it('every relative asset or link referenced by the four READMEs exists', () => {
    for (const f of READMES) {
      const md = readFileSync(join(PROFILE, f), 'utf8');
      for (const m of md.matchAll(/(?:src|srcset|href)="([^"#]+)"|\]\(([^)#\s]+)\)/g)) {
        const ref = m[1] ?? m[2]!;
        if (/^(https?:|mailto:)/.test(ref)) continue;
        expect(existsSync(resolve(dirname(join(PROFILE, f)), ref)), `${f}: ${ref}`).toBe(true);
      }
    }
  });
});

describe('refinement: selector, hero, centred links, stack and focus areas', () => {
  const read = (f: string) => readFileSync(join(PROFILE, f), 'utf8');
  it.each([
    [
      'README.md',
      'ENGINEERING PROFILE',
      'Software Engineer & Tech Entrepreneur',
      'Technology Stack & Tools',
    ],
    [
      'README.pt-BR.md',
      'PERFIL DE ENGENHARIA',
      'Engenheiro de Software e Empreendedor de Tecnologia',
      'Tecnologias e ferramentas',
    ],
  ])('%s: segmented selector, role, centred links, 7 focus areas', (file, eyebrow, role, stack) => {
    const md = read(file);
    expect(
      md.startsWith('<div align="right"><a href=') || md.startsWith('<div align="right"><picture>'),
    ).toBe(true);
    expect(md).not.toMatch(/<sub>(Language|Idioma)<\/sub>/);
    expect(md).toContain(role);
    expect(md).toContain(`## ${stack}`);
    expect(md).not.toMatch(/Audited stack|Stack auditada/);
    expect(md).toMatch(
      /<div align="center"><a href="https:\/\/www\.linkedin\.com[^\n]*Engineering Analytics/,
    );
    expect(md.match(/assets\/glyphs\/\w+\.svg" width="24"/g)).toHaveLength(7 + 2);
    expect(heroSvg(file === 'README.md' ? 'en' : 'pt-BR', 'light')).toContain(eyebrow);
    expect(heroSvg(file === 'README.md' ? 'en' : 'pt-BR', 'light')).toContain(
      'Build. Ship. Repeat.',
    );
  });
  it('stack: unique ids, GIS tools approved by the owner, no unevidenced candidates', () => {
    const ids = TECHS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const labels = TECHS.map((t) => t.label);
    for (const l of ['ArcGIS', 'QGIS', 'PostGIS'])
      expect(labels.filter((x) => x === l)).toHaveLength(1);
    for (const l of ['Railway', 'Caddy', 'GeoServer', 'GraphQL']) expect(labels).not.toContain(l);
    expect(TECHS.filter((t) => !t.logo).every((t) => t.glyph)).toBe(true);
  });
});

describe('B18.5: official links, professional positioning and individual iconography', () => {
  const read = (f: string) => readFileSync(join(PROFILE, f), 'utf8');
  it('LinkedIn is the maintainer-confirmed URL everywhere; the old one is gone', () => {
    for (const f of READMES.slice(0, 2)) {
      expect(read(f)).toContain('https://www.linkedin.com/in/stevansantos/');
      expect(read(f)).not.toContain('510851235');
    }
  });
  it.each([
    ['README.md', ['Co-Founder & Tech Lead', 'Software & Product Engineer']],
    ['README.pt-BR.md', ['Cofundador e Tech Lead', 'Engenharia de Software e Produto']],
  ])(
    '%s: current work with exact roles and clickable company names + external-link icon',
    (f, roles) => {
      const md = read(f);
      for (const r of roles) expect(md).toContain(`**${r}**`);
      expect(md).toContain('<a href="https://higgn.com/pt/"><strong>HIGGN</strong>');
      expect(md).toContain('<a href="https://www.added.today/"><strong>Added Today</strong>');
      expect(md.match(/assets\/icons\/external-link\.light\.svg" width="14"/g)).toHaveLength(2);
      expect(md).not.toMatch(/target="_blank"/);
    },
  );
  it('every chip has an authorised logo file or a distinct Lucide fallback; no category-wide repetition', () => {
    const logos = TECHS.filter((t) => t.logo);
    const fallbacks = TECHS.filter((t) => !t.logo);
    expect(fallbacks.every((t) => t.glyph)).toBe(true);
    expect(new Set(fallbacks.map((t) => t.glyph)).size).toBe(fallbacks.length);
    expect(logos.length + fallbacks.length).toBe(TECHS.length);
  });
  it('rendered marks are visually distinct (hash of the chip without its label), light and dark', () => {
    for (const theme of ['light', 'dark'] as const) {
      const marks = TECHS.map((t) => {
        const svg = chipSvg(t, theme);
        const body = svg
          .replace(/<svg[^>]*>/, '')
          .replace(/<title[^>]*>.*?<\/title>/, '')
          .replace(/<text[^>]*>.*?<\/text>/, '');
        const frame = body.replace(/<rect x="\.5"[^>]*\/>/, '');
        return createHash('sha256')
          .update(frame.replace(/id="[^"]*"|url\(#[^)]*\)|(xlink:)?href="#[^"]*"/g, ''))
          .digest('hex');
      });
      // Codex deliberately reuses the OpenAI mark (no redistributable Codex-specific asset; maintainer-approved fallback).
      const ids = TECHS.map((t) => t.id);
      const distinct = marks.filter((_, i) => ids[i] !== 'codex');
      expect(new Set(distinct).size, theme).toBe(distinct.length);
      expect(marks[ids.indexOf('codex')]).toBe(marks[ids.indexOf('openai')]);
    }
  });
  it('vendored logos are in the manifest with provenance, safe markup and no external references', () => {
    const manifest = JSON.parse(read('assets/logos/manifest.json')) as {
      entries: { file: string; source: string }[];
    };
    for (const t of TECHS.filter((x) => x.logo && !x.logo.startsWith('dash:'))) {
      const e = manifest.entries.find(
        (x) => x.file === (t.logo!.includes('.') ? t.logo : `${t.logo}.svg`),
      );
      expect(e?.source, t.id).toMatch(/devicon|simple-icons|lobehub|PostGIS official|OSGeo\/PROJ/);
    }
  });
});
