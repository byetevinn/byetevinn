import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOGO_ENTRIES, LOGO_MANIFEST, resolveLanguage } from '../language-icons.js';

const SINGLE_COLOUR = new Set(['crystal', 'handlebars', 'rust', 'solidity', 'tex']);
const dir = resolve(import.meta.dirname, '../logos');
const logoId = (n: string) => {
  const v = resolveLanguage(n);
  return v.kind === 'logo' ? v.entry.id : v.kind;
};

describe('resolveLanguage', () => {
  it('maps canonical names and Linguist aliases to the same logo, case-insensitively', () => {
    expect(logoId('TypeScript')).toBe('typescript');
    expect(logoId('ts')).toBe('typescript');
    expect(logoId('C++')).toBe('cpp');
    expect(logoId('cpp')).toBe(logoId('C++'));
    expect(logoId('C#')).not.toBe(logoId('C++'));
    expect(logoId('golang')).toBe(logoId('Go'));
    expect(logoId(' PYTHON ')).toBe('python');
    expect(logoId('HTML')).toBe('html');
    expect(logoId('CSS')).toBe('css');
    expect(logoId('SCSS')).toBe(logoId('sass'));
    expect(logoId('Jupyter Notebook')).toBe(logoId('jupyter'));
  });
  it('generic shell is a terminal; only Bash gets the Bash logo', () => {
    expect(logoId('Shell')).toBe('shell');
    expect(logoId('sh')).toBe('shell');
    expect(logoId('Bash')).toBe('bash');
  });
  it('Other and unknown names get semantic fallbacks, never a borrowed logo', () => {
    expect(logoId('Other')).toBe('other');
    expect(logoId('Outros')).toBe('other');
    expect(logoId('Brainfuck')).toBe('fallback');
    expect(logoId('')).toBe('fallback');
  });
  it('resolves the B15 gap languages to their own logos without alias collisions', () => {
    expect(logoId('Vue')).toBe('vue');
    expect(logoId('vue.js')).toBe('vue');
    expect(logoId('GraphQL')).toBe('graphql');
    expect(logoId('Less')).toBe('less');
    expect(logoId('Objective-C')).toBe('objective-c');
    expect(logoId('objc')).toBe('objective-c');
    expect(logoId('Objective-C++')).toBe('fallback');
    expect(logoId('SCSS')).not.toBe(logoId('Less'));
  });
  it('covers every language the synthetic fixtures use', () => {
    for (const n of ['TypeScript', 'Python', 'CSS', 'HTML', 'JavaScript']) {
      expect(resolveLanguage(n).kind).toBe('logo');
    }
  });
});

describe('logo catalog', () => {
  it('is versioned with provenance and licence', () => {
    expect(LOGO_MANIFEST.version).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(LOGO_MANIFEST.license).toMatch(/MIT/);
    expect(LOGO_ENTRIES.length).toBeGreaterThanOrEqual(70);
  });
  it('every file exists, matches its pinned hash and is a safe coloured SVG', () => {
    const ids = new Set<string>();
    for (const e of LOGO_ENTRIES) {
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
      const svg = readFileSync(resolve(dir, e.file), 'utf8');
      expect(createHash('sha256').update(svg).digest('hex')).toBe(
        (
          JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8')) as {
            entries: Array<{ id: string; sha256: string }>;
          }
        ).entries.find((x) => x.id === e.id)!.sha256,
      );
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toMatch(
        /<script|<foreignObject|<image|\son[a-z]+\s*=|javascript:|https?:\/\/(?!www\.w3\.org)/i,
      );
      expect(svg).not.toMatch(/currentColor/);
      // these official marks are single-colour (black) in their original form
      if (!SINGLE_COLOUR.has(e.id))
        expect(svg).toMatch(/fill="#|fill="url|style=|stop-color|fill="rgb/);
    }
  });
});
