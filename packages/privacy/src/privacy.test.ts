import { describe, expect, it } from 'vitest';
import {
  assertPublishable,
  escapeXml,
  findSensitiveStrings,
  suppressSmallCounts,
} from './index.js';
import type { PublicDataset } from './index.js';

// Synthetic canaries (not real credentials).
const CANARIES = [
  ['token', 'ghp_' + 'a'.repeat(36)],
  ['token', 'github_pat_' + 'B'.repeat(30)],
  ['url', 'https://example.test/private/repo'],
  ['git-url', 'git@example.test:org/secret.git'],
  ['sha', 'a'.repeat(40)],
  ['email', 'someone@example.test'],
  ['path', '/home/user/secret-project'],
  ['private-key', '-----BEGIN RSA PRIVATE KEY-----'],
] as const;

function base(): PublicDataset {
  return {
    schemaVersion: '1.0.0',
    generatedAt: '2026-01-01T00:00:00Z',
    lastSuccessfulSyncAt: null,
    displayTimezone: 'America/Sao_Paulo',
    periods: [
      {
        period: '2026-01',
        metrics: {
          prsCreated: { status: 'observed', value: 12, suppressed: false },
          issues: { status: 'zero', value: 0, suppressed: false },
        },
      },
    ],
  };
}

describe('assertPublishable', () => {
  it('accepts a valid, authorized dataset', () => {
    expect(assertPublishable(base(), { authorized: true }).schemaVersion).toBe('1.0.0');
  });

  it('fails closed when not authorized', () => {
    expect(() => assertPublishable(base(), { authorized: false })).toThrow(/not authorized/);
  });

  it('rejects unknown fields at top level and nested', () => {
    expect(() => assertPublishable({ ...base(), repo: 'x' }, { authorized: true })).toThrow();
    const nested = base();
    (nested.periods[0] as Record<string, unknown>)['extra'] = 1;
    expect(() => assertPublishable(nested, { authorized: true })).toThrow(/schema/);
  });

  it('rejects invalid values', () => {
    const bad = base();
    bad.periods[0]!.metrics['prsCreated'] = { status: 'observed', value: -1, suppressed: false };
    expect(() => assertPublishable(bad, { authorized: true })).toThrow(/schema/);
  });

  it.each(CANARIES)('blocks %s canary in a metric name key', (rule, canary) => {
    const data = base();
    (data.periods[0]!.metrics as Record<string, unknown>)[canary] = {
      status: 'observed',
      value: 1,
      suppressed: false,
    };
    expect(() => assertPublishable(data, { authorized: true })).toThrow(new RegExp(`${rule}@`));
  });

  it('never echoes the sensitive value in the error', () => {
    const [, canary] = CANARIES[0];
    const data = { ...base(), generatedAt: canary };
    expect(() => assertPublishable(data, { authorized: true })).toThrow(/token@/);
    let message = '';
    try {
      assertPublishable(data, { authorized: true });
    } catch (e) {
      message = String(e);
    }
    expect(message).not.toContain(canary);
  });
});

describe('findSensitiveStrings', () => {
  it.each(CANARIES)('detects %s in deeply nested values', (rule, canary) => {
    const found = findSensitiveStrings({ a: [{ b: { c: `text ${canary}` } }] });
    expect(found.map((f) => f.rule)).toContain(rule);
  });

  it('ignores harmless text', () => {
    expect(findSensitiveStrings({ label: 'Pull requests', n: 3 })).toEqual([]);
  });
});

describe('suppressSmallCounts', () => {
  it('hides small non-zero counts but keeps zero and large values', () => {
    const data = base();
    data.periods[0]!.metrics['small'] = { status: 'observed', value: 2, suppressed: false };
    const out = suppressSmallCounts(data, 5).periods[0]!.metrics;
    expect(out['small']).toEqual({ status: 'incomplete', value: null, suppressed: true });
    expect(out['issues']?.value).toBe(0);
    expect(out['prsCreated']?.value).toBe(12);
  });
});

describe('escapeXml', () => {
  it('escapes markup and strips invalid control characters', () => {
    expect(escapeXml(`<a href="x">&'</a>\u0001`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
  });
});
