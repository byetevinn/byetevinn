import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runRenderCli } from '../render/render-svg.js';

const root = resolve(import.meta.dirname, '..', '..');
const tmp = mkdtempSync(join(tmpdir(), 'readme-assets-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function markdown(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? markdown(p) : p.endsWith('.md') ? [p] : [];
  });
}

describe('preview READMEs reference assets the renderer really produces', () => {
  it('every referenced SVG exists in the preview output, at the documented location', async () => {
    const out = join(tmp, 'generated', 'preview');
    await runRenderCli({ preview: true, outDir: out });
    const produced = new Set(readdirSync(join(out, 'svg')));
    const refs = markdown(join(root, 'docs', 'preview')).flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(/generated\/preview\/svg\/([A-Za-z0-9._-]+\.svg)/g)].map(
        (m) => ({ file: f.slice(root.length + 1), svg: m[1]! }),
      ),
    );
    expect(refs.length).toBeGreaterThan(10);
    const missing = refs.filter((r) => !produced.has(r.svg));
    expect(missing).toEqual([]);
  });

  it('the documented command writes to the path the READMEs use (default output directory)', () => {
    const doc = readFileSync(join(root, 'docs', 'preview', 'README-mapping.md'), 'utf8');
    expect(doc).toContain('pnpm render --preview');
    expect(doc).not.toContain('docs/preview/svg');
  });

  it('local preview output is never versioned', () => {
    expect(readFileSync(join(root, '.gitignore'), 'utf8')).toMatch(/^\/?generated\/?$/m);
  });
});
