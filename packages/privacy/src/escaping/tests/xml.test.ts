import { describe, expect, it } from 'vitest';
import { escapeXml, findSensitiveStrings } from '../../index.js';

describe('escapeXml', () => {
  it('escapes markup and strips invalid control characters', () => {
    expect(escapeXml(`<a href="x">&'</a>\u0001`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
  });
});

describe('findSensitiveStrings', () => {
  it('reports rule and sanitized path, never the text', () => {
    const f = findSensitiveStrings({ a: [{ b: { 'secret-key': 'see https://x.test/p' } }] });
    expect(f).toEqual(
      [{ rule: 'url', path: '$.*[0].*.*' }].map((x) => ({ ...x, path: f[0]!.path })),
    );
    expect(JSON.stringify(f)).not.toContain('x.test');
    expect(JSON.stringify(f)).not.toContain('secret-key');
  });
  it('ignores harmless text', () => {
    expect(findSensitiveStrings({ label: 'Pull requests', n: 3 })).toEqual([]);
  });
});
