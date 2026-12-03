import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkContracts } from '../checks/check-contracts.js';
import { brokenLinks } from '../checks/check-links.js';
import { findLeaks } from '../checks/check-privacy.js';
import { findViolations } from '../checks/check-lines.js';
import { checkArtifacts } from '../checks/verify-build.js';

function tmp(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'byetevinn-'));
  for (const [rel, content] of Object.entries(files)) {
    const p = join(root, rel);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, content);
  }
  return root;
}

describe('check:links', () => {
  it('accepts existing, external, anchor and planned-future targets', () => {
    const root = tmp({
      'README.md':
        '[a](docs/a.md) [e](https://example.test) [h](#top) [f](README.pt-BR.md) [m](docs/design/design-system.md#x)',
      'docs/a.md': 'ok',
    });
    expect(brokenLinks(root)).toEqual([]);
  });
  it('reports broken relative links', () => {
    const root = tmp({ 'README.md': '[x](docs/missing.md) [y](nope/readme.md)' });
    expect(brokenLinks(root)).toHaveLength(2);
  });
});

describe('check:privacy', () => {
  it('flags tokens and keys without echoing them', () => {
    const token = 'ghp_' + 'q'.repeat(36);
    const root = tmp({
      'a.txt': `x ${token}`,
      'b.txt': 'fine',
      'c.txt': '-----BEGIN ' + 'PRIVATE KEY-----',
    });
    const hits = findLeaks([join(root, 'a.txt'), join(root, 'b.txt'), join(root, 'c.txt')]);
    expect(hits).toHaveLength(2);
    expect(hits.join()).not.toContain(token);
  });
});

describe('verify:build artifacts', () => {
  const pkg = (dir: string, json: object) => ({
    dir,
    name: 'p',
    json: { name: 'p', ...json } as never,
  });

  it('fails when dist is missing (no silent no-op build)', () => {
    const root = tmp({ 'package.json': '{}' });
    const problems = checkArtifacts(pkg(root, { scripts: { build: 'tsc' } }));
    expect(problems.join()).toContain('dist/ not produced');
  });
  it('fails without a build script and when exports point to nothing', () => {
    const root = tmp({ 'dist/index.js': 'export const a = 1;' });
    const problems = checkArtifacts(
      pkg(root, { exports: { '.': { default: './dist/index.js', types: './dist/index.d.ts' } } }),
    );
    expect(problems.join()).toContain('missing build script');
    expect(problems.join()).toContain('index.d.ts missing');
  });
  it('rejects shipped tests and accepts a complete package', () => {
    const files = { 'dist/index.js': 'x', 'dist/index.d.ts': 'x' };
    const exportsMap = { '.': { default: './dist/index.js', types: './dist/index.d.ts' } };
    const ok = tmp(files);
    expect(checkArtifacts(pkg(ok, { scripts: { build: 'tsc' }, exports: exportsMap }))).toEqual([]);
    const bad = tmp({ ...files, 'dist/a.test.js': 'x' });
    expect(
      checkArtifacts(pkg(bad, { scripts: { build: 'tsc' }, exports: exportsMap })).join(),
    ).toContain('test files');
  });
});

describe('check:lines', () => {
  it('flags code over 300 lines and tests over 400', () => {
    const big = (n: number) =>
      Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join('\n');
    const root = tmp({
      'a.ts': big(301),
      'b.ts': big(300),
      'c.test.ts': big(401),
      'd.test.ts': big(400),
    });
    const bad = findViolations(
      ['a.ts', 'b.ts', 'c.test.ts', 'd.test.ts'].map((f) => join(root, f)),
    );
    expect(bad).toHaveLength(2);
  });
});

describe('check:contracts', () => {
  it('passes for the current catalog and fixture', () => {
    expect(checkContracts()).toEqual([]);
  });
});
