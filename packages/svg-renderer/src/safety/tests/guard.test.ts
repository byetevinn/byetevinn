import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { RenderError, assertSafeSvg, isWellFormed, prepare } from '../guard.js';

const fx = () => structuredClone(syntheticFixtures()['full']!);
const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return e instanceof RenderError ? e.code : 'OTHER';
  }
  return 'NONE';
};

describe('prepare (input boundary)', () => {
  it('accepts a valid dataset only in the matching mode', () => {
    expect(code(() => prepare(fx(), { preview: true }))).toBe('NONE');
    expect(code(() => prepare(fx(), { preview: false }))).toBe('NOT_PREVIEW'); // synthetic data never rendered as real
    const real = { ...fx(), synthetic: false, dataScope: 'private-aggregates' };
    expect(code(() => prepare(real, { preview: false }))).toBe('NONE');
    expect(code(() => prepare(real, { preview: true }))).toBe('NOT_PREVIEW');
  });
  it('rejects invalid structure, extra fields and sensitive strings (TypeScript brands are not trusted)', () => {
    expect(code(() => prepare({}, { preview: true }))).toBe('DATASET_INVALID');
    expect(code(() => prepare({ ...fx(), extra: 1 }, { preview: true }))).toBe('DATASET_INVALID');
    expect(
      code(() => prepare({ ...fx(), generatedAt: 'ghp_' + 'a'.repeat(36) }, { preview: true })),
    ).toBe('DATASET_INVALID');
    expect(code(() => prepare(null, { preview: true }))).toBe('DATASET_INVALID');
  });
});

describe('assertSafeSvg (output guard)', () => {
  const ok =
    '<svg xmlns="http://www.w3.org/2000/svg"><title>a</title><rect width="1" height="1"/></svg>';
  it('accepts well-formed, inert SVG', () => {
    expect(assertSafeSvg(ok)).toBe(ok);
    expect(isWellFormed(ok)).toBe(true);
  });
  it.each([
    ['script', '<svg><script>alert(1)</script></svg>'],
    ['event handler', '<svg><rect onload="x()"/></svg>'],
    ['foreignObject', '<svg><foreignObject/></svg>'],
    ['external href', '<svg><a href="https://example.test/x"><rect/></a></svg>'],
    ['javascript url', '<svg><a href="javascript:x()"><rect/></a></svg>'],
    ['image', '<svg><image href="data:image/png;base64,AAAA"/></svg>'],
    [
      'css import / external url',
      '<svg><style>@import "x.css"; .a{fill:url(https://example.test/x)}</style></svg>',
    ],
    ['unbalanced', '<svg><g></svg>'],
    ['token in text', `<svg><text>${'ghp_' + 'b'.repeat(36)}</text></svg>`],
    ['url in metadata', '<svg><title>https://example.test/private/repo</title></svg>'],
    ['path in attribute', '<svg><rect data-x="/home/user/secret-project"/></svg>'],
  ])('rejects %s', (_n, svg) => {
    expect(code(() => assertSafeSvg(svg))).toBe('UNSAFE_SVG');
  });
  it('allows internal fragment references', () => {
    expect(() =>
      assertSafeSvg('<svg><defs><pattern id="p"/></defs><rect fill="url(#p)"/></svg>'),
    ).not.toThrow();
  });
});
