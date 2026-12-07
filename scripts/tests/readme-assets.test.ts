import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runRenderCli } from '../render/render-svg.js';

const root = resolve(import.meta.dirname, '..', '..');
const tmp = mkdtempSync(join(tmpdir(), 'readme-assets-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const RAW = 'https://raw.githubusercontent.com/byetevinn/byetevinn/generated/svg/';
const RAW_SVG = new RegExp(`${RAW.replaceAll('.', '\\.')}([A-Za-z0-9._-]+\\.svg)`, 'g');
const READMES = [
  'README.md',
  'README.pt-BR.md',
  'analytics/README.md',
  'analytics/README.pt-BR.md',
].map((f) => join(root, f));

describe('published READMEs reference assets the renderer really produces', () => {
  it('every referenced SVG exists in the renderer output, served from the generated branch', async () => {
    const out = join(tmp, 'generated', 'preview');
    await runRenderCli({ preview: true, outDir: out });
    const produced = new Set(readdirSync(join(out, 'svg')));
    const refs = READMES.flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(RAW_SVG)].map((m) => ({
        file: f.slice(root.length + 1),
        svg: m[1]!,
      })),
    );
    expect(refs.length).toBeGreaterThan(10);
    const missing = refs.filter((r) => !produced.has(r.svg));
    expect(missing).toEqual([]);
  });

  it('READMEs never point at local preview output or private/synthetic sources', () => {
    for (const f of READMES) {
      const md = readFileSync(f, 'utf8');
      expect(md, f).not.toContain('generated/preview');
      expect(md, f).not.toMatch(/preview\/design-review|portfolio-stevan|@gmail\./i);
    }
  });

  it('every README links the dashboard in its own language and keeps the language switch', () => {
    const lang = (f: string) => (f.endsWith('pt-BR.md') ? 'pt-BR' : 'en');
    for (const f of READMES) {
      const md = readFileSync(f, 'utf8');
      expect(md, f).toContain(`https://byetevinn.github.io/byetevinn/?`);
      expect(md, f).toContain(`lang=${lang(f)}`);
      expect(md, f).not.toContain(`lang=${lang(f) === 'en' ? 'pt-BR' : 'en'}`);
    }
  });

  it('local preview output is never versioned', () => {
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\/?generated\/?$/m);
  });
});
