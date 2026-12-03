import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import {
  loadSealedDataset,
  publishDataset,
  sealApproved,
  type ApprovedDataset,
} from '@byetevinn/privacy';
import { RenderError, assertSafeSvg, isWellFormed, prepare } from '../guard.js';

const fx = () => structuredClone(syntheticFixtures()['full']!);
const realCandidate = () => ({
  ...fx(),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return e instanceof RenderError ? e.code : 'OTHER';
  }
  return 'NONE';
};

describe('prepare (input boundary)', () => {
  it('accepts a valid dataset only in the matching mode and requires gate provenance for real data', () => {
    expect(code(() => prepare(fx(), { preview: true }))).toBe('NONE');
    expect(code(() => prepare(fx(), { preview: false }))).toBe('NOT_PREVIEW');
    const unapproved = realCandidate();
    expect(code(() => prepare(unapproved, { preview: false }))).toBe('NOT_APPROVED');
    expect(code(() => prepare(unapproved as unknown as ApprovedDataset, { preview: false }))).toBe(
      'NOT_APPROVED',
    );
    const approved = publishDataset(
      unapproved,
      { authorized: true },
      { previous: 'first-publication' },
    );
    expect(code(() => prepare(approved, { preview: false }))).toBe('NONE');
    expect(code(() => prepare(approved, { preview: true }))).toBe('NOT_PREVIEW');
  });

  const KEY = 'k'.repeat(40);
  const approvedOf = () =>
    publishDataset(realCandidate(), { authorized: true }, { previous: 'first-publication' });
  const bad = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      return (e as { code?: string }).code ?? 'OTHER';
    }
    return 'NONE';
  };

  it('re-admits persisted JSON only with a valid provenance seal (trusted key)', () => {
    const approved = approvedOf();
    const seal = sealApproved(approved, KEY);
    const persisted = JSON.parse(JSON.stringify(approved)) as unknown;
    const again = loadSealedDataset(persisted, seal, KEY);
    expect(code(() => prepare(again, { preview: false }))).toBe('NONE');
    // plain parsed JSON (no seal check) is not approved, even though its content is identical
    expect(code(() => prepare(persisted, { preview: false }))).toBe('NOT_APPROVED');
  });

  it('rejects self-declared hashes, wrong key, tampered content and malformed seals', () => {
    const approved = approvedOf();
    const seal = sealApproved(approved, KEY);
    const persisted = JSON.parse(JSON.stringify(approved)) as ReturnType<typeof realCandidate>;
    const forged = { digest: seal.digest, mac: '0'.repeat(64) };
    expect(bad(() => loadSealedDataset(persisted, forged, KEY))).toBe('SEAL_INVALID');
    expect(bad(() => loadSealedDataset(persisted, seal, 'x'.repeat(40)))).toBe('SEAL_INVALID');
    expect(bad(() => loadSealedDataset(persisted, { digest: 'zz', mac: 'zz' }, KEY))).toBe(
      'SEAL_INVALID',
    );
    expect(bad(() => loadSealedDataset(persisted, null, KEY))).toBe('SEAL_INVALID');
    const tampered = structuredClone(persisted);
    tampered.periods[0]!.metrics.commitsObserved = { status: 'observed', value: 999999 };
    expect(bad(() => loadSealedDataset(tampered, seal, KEY))).toBe('SEAL_INVALID');
    expect(bad(() => loadSealedDataset(fx(), seal, KEY))).toBe('SYNTHETIC_MISMATCH');
  });

  it('prevents and detects mutation of an approved dataset, nested included', () => {
    const approved = approvedOf() as unknown as ReturnType<typeof realCandidate>;
    expect(() => {
      approved.periods[0]!.metrics.commitsObserved = { status: 'observed', value: 1 };
    }).toThrow();
    expect(() => {
      approved.coverage.push(approved.coverage[0]!);
    }).toThrow();
    expect(code(() => prepare(structuredClone(approved), { preview: false }))).toBe('NOT_APPROVED');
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
  it.each([
    ['DOCTYPE', '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>'],
    ['entity declaration', '<svg><!ENTITY a "b"></svg>'],
    ['mismatched tags', '<svg><g></rect></svg>'],
    ['not svg root', '<html><svg/></html>'],
    [
      'xlink external',
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="http://x.test"/></svg>',
    ],
    ['use', '<svg><use href="http://x.test/a.svg#b"/></svg>'],
  ])('real XML parser rejects %s', (_n, svg) => {
    expect(code(() => assertSafeSvg(svg))).toBe('UNSAFE_SVG');
  });

  it('allows internal fragment references', () => {
    expect(() =>
      assertSafeSvg('<svg><defs><pattern id="p"/></defs><rect fill="url(#p)"/></svg>'),
    ).not.toThrow();
  });
});
