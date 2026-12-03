import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset, type ApprovedDataset } from '@byetevinn/privacy';
import { RenderError, assertSafeSvg, isWellFormed, prepare } from '../guard.js';

const fx = () => structuredClone(syntheticFixtures()['full']!);
const realCandidate = () => ({
  ...fx(),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
function canonical(v: unknown): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(sort)
      : x !== null && typeof x === 'object'
        ? Object.fromEntries(
            Object.entries(x as Record<string, unknown>)
              .filter(([, y]) => y !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, y]) => [k, sort(y)]),
          )
        : x;
  return JSON.stringify(sort(v));
}
const sha = (v: unknown) => createHash('sha256').update(canonical(v)).digest('hex');
function hashesFor(d: ReturnType<typeof realCandidate>) {
  const metrics = sha({ periods: d.periods, records: d.records, languages: d.languages });
  const coverage = sha(d.coverage);
  const methodology = sha({
    schemaVersion: d.schemaVersion,
    methodologyVersion: d.methodologyVersion,
    tz: d.displayTimezone,
    dataScope: d.dataScope,
    granularity: d.granularity,
  });
  const authorization = sha('auth');
  const content = sha({ metrics, coverage, methodology, authorization });
  return { metrics, coverage, methodology, authorization, content };
}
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

  it('accepts persisted approved JSON with valid hashes and rejects tampered datasets', () => {
    const approved = publishDataset(
      realCandidate(),
      { authorized: true },
      { previous: 'first-publication' },
    );
    const persisted = JSON.parse(JSON.stringify(approved)) as ReturnType<typeof realCandidate>;
    const hashes = hashesFor(persisted);
    expect(code(() => prepare(persisted, { preview: false, hashes }))).toBe('NONE');

    const tampered = structuredClone(persisted);
    tampered.periods[0]!.metrics.commitsObserved = { status: 'observed', value: 999999 };
    expect(code(() => prepare(tampered, { preview: false, hashes }))).toBe('DATASET_TAMPERED');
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
