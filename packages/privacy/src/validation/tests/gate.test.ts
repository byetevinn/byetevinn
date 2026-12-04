import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import * as api from '../../index.js';
import {
  loadSealedDataset,
  PrivacyError,
  publishDataset,
  sealApproved,
  type ApprovedDataset,
} from '../../index.js';

const AUTH = { authorized: true, allowSynthetic: true };
const base = (): any => structuredClone(syntheticDataset());

// Synthetic canaries (not real credentials).
const CANARIES = {
  token: 'ghp_' + 'a'.repeat(36),
  patToken: 'github_pat_' + 'B'.repeat(30),
  url: 'https://example.test/private/repo',
  gitUrl: 'git@example.test:org/secret.git',
  sha: 'c'.repeat(40),
  email: 'someone@example.test',
  path: '/home/user/secret-project',
  winPath: 'C:\\Users\\secret\\proj',
  privateKey: '-----BEGIN ' + 'RSA PRIVATE KEY-----',
  privateId: 'acme-internal-billing-repo',
};

type Opts = Partial<Parameters<typeof publishDataset>[2]>;
const publish = (input: unknown, options: Opts = {}): ApprovedDataset =>
  publishDataset(input, AUTH, { previous: 'first-publication', ...options });

function blocked(input: unknown, options?: Opts): PrivacyError {
  try {
    publish(input, options);
  } catch (e) {
    expect(e).toBeInstanceOf(PrivacyError);
    return e as PrivacyError;
  }
  throw new Error('expected the gate to block');
}

/** Everything an operator could see: message, code, diagnostics, stack. */
const surface = (e: PrivacyError): string =>
  JSON.stringify({ m: e.message, c: e.code, d: e.diagnostics }) + String(e.stack);

describe('publishDataset: fail-closed basics', () => {
  it('publishes a valid authorized dataset', () => {
    expect(publish(base()).schemaVersion).toBe('3.0.0');
  });
  it('blocks when not authorized', () => {
    expect(() =>
      publishDataset(base(), { authorized: false }, { previous: 'first-publication' }),
    ).toThrow(/NOT_AUTHORIZED/);
  });
  it('only exposes the gate: suppression cannot be bypassed through the package API', () => {
    expect(Object.keys(api).sort()).toEqual(
      [
        'DEFAULT_POLICY',
        'PolicySchema',
        'canonicalDigest',
        'canonicalJson',
        'loadSealedDataset',
        'sealApproved',
        'sealDigest',
        'verifySeal',
        'PrivacyError',
        'escapeXml',
        'findSensitiveStrings',
        'isApprovedDataset',
        'publishDataset',
        'safePath',
      ].sort(),
    );
  });
  it('rejects unknown metrics, extra fields and invalid structure with SCHEMA_INVALID', () => {
    const d = base();
    d.periods[0].metrics.notInCatalog = { status: 'observed', value: 1 };
    expect(blocked(d).code).toBe('SCHEMA_INVALID');
    expect(blocked({ ...base(), extra: 1 }).code).toBe('SCHEMA_INVALID');
    expect(blocked({}).code).toBe('SCHEMA_INVALID');
    expect(blocked('nope').code).toBe('SCHEMA_INVALID');
  });
});

describe('synthetic fixtures are never published as real metrics', () => {
  it('rejects synthetic data in a real publication and real data in a preview', () => {
    expect(() =>
      publishDataset(base(), { authorized: true }, { previous: 'first-publication' }),
    ).toThrow(/SYNTHETIC_MISMATCH/);
    const real = base();
    real.synthetic = false;
    real.dataScope = 'private-aggregates';
    expect(blocked(real).code).toBe('SYNTHETIC_MISMATCH');
    expect(() =>
      publishDataset(real, { authorized: true }, { previous: 'first-publication' }),
    ).not.toThrow();
  });
});

describe('F02: error surfaces never reproduce keys or values', () => {
  const places: Array<[string, (d: any, c: string) => void]> = [
    ['value in a contract field', (d, c) => (d.generatedAt = c)],
    ['value in a nested array', (d, c) => (d.languages[0].language = c)],
    ['value inside a metric', (d, c) => (d.periods[0].metrics.prsCreated.value = c)],
    ['top-level object key', (d, c) => (d[c] = 1)],
    ['nested object key', (d, c) => (d.sync[c] = 1)],
    ['metric-name key', (d, c) => (d.periods[0].metrics[c] = { status: 'observed', value: 1 })],
    ['key inside array element', (d, c) => (d.coverage[0][c] = 'x')],
    ['value in coverage', (d, c) => (d.coverage[0].source = c)],
    ['array of strings', (d, c) => (d.extra = [[c]])],
  ];

  for (const [name, canary] of Object.entries(CANARIES)) {
    it.each(places)(`${name} canary as %s`, (_label, put) => {
      const d = base();
      put(d, canary);
      const err = blocked(d);
      expect(surface(err)).not.toContain(canary);
      // Also none of the distinctive fragments of the canary.
      expect(surface(err)).not.toMatch(/acme-internal|ghp_a|secret|example\.test|github_pat_B/);
    });
  }

  it('keeps useful diagnostics: code plus sanitized path', () => {
    const d = base();
    d.sync[CANARIES.privateId] = 1;
    const err = blocked(d);
    expect(err.code).toBe('SCHEMA_INVALID');
    expect(err.diagnostics.length).toBeGreaterThan(0);
    const t = base();
    t.periods[0].metrics.prsCreated.value = CANARIES.token;
    const e2 = blocked(t);
    expect(e2.code).toBe('SENSITIVE_CONTENT');
    expect(e2.diagnostics).toEqual([
      { code: 'token', path: '$.periods[0].metrics.prsCreated.value' },
    ]);
  });

  it('replaces arbitrary keys by * in paths', () => {
    const d = base();
    d.periods[0].metrics[CANARIES.url] = 1;
    expect(blocked(d).diagnostics.map((x) => x.path)).toContain('$.periods[0].metrics.*');
  });

  it('does not leak zod messages for invalid enum values', () => {
    const d = base();
    d.languages[0].language = 'SecretInternalLanguage';
    expect(surface(blocked(d))).not.toContain('SecretInternalLanguage');
  });
});

describe('F07: mandatory suppression', () => {
  const metrics = (d: any, i = 0) => d.periods[i].metrics;

  it('hides small non-zero counts, keeps zero and large values, distinguishes suppressed from zero', () => {
    const d = base();
    metrics(d).prsCreated = { status: 'observed', value: 3 };
    const out = publish(d).periods[0]!.metrics;
    expect(out.prsCreated).toEqual({ status: 'suppressed', value: null });
    expect(out.issuesCreated).toEqual({ status: 'zero', value: 0 });
    expect(out.linesAdded?.value).toBe(900);
  });

  it('is always applied and honours a stricter policy', () => {
    const out = publish(base(), { policy: { minCount: 20 } }).periods[0]!.metrics;
    expect(out.prsCreated?.status).toBe('suppressed');
  });

  it('rejects invalid policy parameters (cannot weaken below the minimum)', () => {
    for (const minCount of [0, 1, -3, 2.5, 1001, Number.NaN]) {
      expect(blocked(base(), { policy: { minCount } }).code).toBe('POLICY_INVALID');
    }
    expect(blocked(base(), { policy: { minCount: 5, extra: 1 } as never }).code).toBe(
      'POLICY_INVALID',
    );
  });

  it('propagates over arithmetic relations (no recovery by difference)', () => {
    const d = base();
    metrics(d).linesRemoved = { status: 'observed', value: 3 };
    metrics(d).linesModified = { status: 'observed', value: 903 };
    metrics(d).netGrowth = { status: 'observed', value: 897 };
    const out = publish(d).periods[0]!.metrics;
    for (const id of ['linesRemoved', 'linesModified', 'netGrowth', 'linesAdded'] as const) {
      expect(out[id]?.status).toBe('suppressed');
    }
  });

  it('hides parent totals when a child period is hidden (day→month→year)', () => {
    const d = base();
    d.granularity.day = 'available';
    d.periods.push({
      period: { granularity: 'day', date: '2026-01-10' },
      state: 'complete',
      metrics: { prsCreated: { status: 'observed', value: 2 } },
    });
    d.periods.push({
      period: { granularity: 'year', year: 2026 },
      state: 'partial',
      metrics: { prsCreated: { status: 'partial', value: 400 } },
    });
    const out = publish(d);
    const status = (i: number) => out.periods[i]!.metrics.prsCreated?.status;
    expect([status(0), status(2), status(3)]).toEqual(['suppressed', 'suppressed', 'suppressed']);
  });

  it('keeps cells hidden in the previous snapshot hidden (anti snapshot diff)', () => {
    const first = base();
    metrics(first).prsCreated = { status: 'observed', value: 2 };
    const prev = publish(first);
    const second = base();
    metrics(second).prsCreated = { status: 'observed', value: 40 };
    const out = publish(second, { previous: prev });
    expect(out.periods[0]!.metrics.prsCreated?.status).toBe('suppressed');
    expect(publish(second).periods[0]!.metrics.prsCreated?.value).toBe(40);
  });

  it('is idempotent', () => {
    const d = base();
    metrics(d).prsCreated = { status: 'observed', value: 3 };
    const once = publish(d);
    expect(publish(once)).toEqual(once);
  });

  it('does not mutate its input', () => {
    const d = base();
    metrics(d).prsCreated = { status: 'observed', value: 3 };
    const copy = structuredClone(d);
    publish(d);
    expect(d).toEqual(copy);
  });
});

describe('account-activity local-only isolation', () => {
  it('rejects account-activity without localOnly/allowLocalOnly or with publicOrigin', () => {
    const d = base();
    d.activityScope = 'account-activity';
    expect(blocked(d).code).toBe('SCHEMA_INVALID');

    d.synthetic = false;
    d.localOnly = true;
    d.dataScope = 'private-aggregates';
    expect(
      (() => {
        try {
          publishDataset(
            d,
            { authorized: true, allowLocalOnly: true },
            {
              previous: 'first-publication',
              policy: { minCount: 5, localOnly: true, publicOrigin: true },
            },
          );
          return null;
        } catch (e) {
          return (e as PrivacyError).code;
        }
      })(),
    ).toBe('NOT_AUTHORIZED');
    expect(() =>
      publishDataset(
        d,
        { authorized: true },
        { previous: 'first-publication', policy: { minCount: 5, localOnly: true } },
      ),
    ).toThrow(PrivacyError);

    const ok = publishDataset(
      d,
      { authorized: true, allowLocalOnly: true },
      {
        previous: 'first-publication',
        policy: { minCount: 5, localOnly: true, accountActivity: true },
      },
    );
    expect(ok.activityScope).toBe('account-activity');
    const seal = sealApproved(ok, 'k'.repeat(40));
    expect(() => loadSealedDataset(ok, seal, 'k'.repeat(40))).toThrow(PrivacyError);
    expect(
      loadSealedDataset(ok, seal, 'k'.repeat(40), { allowLocalOnly: true }).activityScope,
    ).toBe('account-activity');
  });
});
