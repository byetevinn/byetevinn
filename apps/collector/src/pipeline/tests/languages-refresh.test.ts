import { describe, expect, it } from 'vitest';
import type { PublicDataset } from '@byetevinn/contracts';
import { createMemoryFs } from '@byetevinn/storage';
import {
  cachedLanguages,
  LANGUAGES_PARTIAL_TTL_MS,
  LANGUAGES_TTL_MS,
  type LangResult,
} from '../languages-cache.js';
import { T0 } from '../../../tests/helpers/pipeline-testkit.js';

const ITEMS: PublicDataset['languages'] = [
  { basis: 'repository-bytes', language: 'TypeScript', percent: 100 },
];
const result = (status: 'complete' | 'partial' | 'unavailable'): LangResult => ({
  items: status === 'unavailable' ? [] : ITEMS,
  coverage: { source: 'languages', status, from: '2026-02-18', to: '2026-03-10' },
});
const ctx = {
  now: T0,
  ttl: LANGUAGES_TTL_MS,
  authFingerprint: 'fp',
  methodologyVersion: 'm1',
  scope: 's',
};

describe('F37/F31: a provider answer is not automatically a successful refresh', () => {
  it('unavailable coverage is a failed refresh: not cached, retried on the next run', async () => {
    const fs = createMemoryFs();
    let calls = 0;
    const provider = async () => {
      calls++;
      return result('unavailable');
    };
    const first = await cachedLanguages(fs, provider, ctx);
    expect(first).toMatchObject({ status: 'refresh-failed', value: null });
    expect(fs.files.has('indexes/languages.json')).toBe(false);
    const second = await cachedLanguages(fs, provider, { ...ctx, now: T0 + 60_000 });
    expect(second.status).toBe('refresh-failed');
    expect(calls).toBe(2);
  });

  it('a failed refresh after an invalidation reports it, and stale data is never reused', async () => {
    const fs = createMemoryFs();
    await cachedLanguages(fs, async () => result('complete'), ctx);
    const r = await cachedLanguages(fs, async () => result('unavailable'), {
      ...ctx,
      authFingerprint: 'fp-revoked',
      now: T0 + 60_000,
    });
    expect(r).toMatchObject({
      status: 'invalidated-refresh-failed',
      value: null,
      invalidated: true,
    });
  });

  it('partial coverage is cached only briefly, complete coverage for the full TTL', async () => {
    const partialFs = createMemoryFs();
    let partialCalls = 0;
    const partial = async () => (partialCalls++, result('partial'));
    await cachedLanguages(partialFs, partial, ctx);
    const soon = await cachedLanguages(partialFs, partial, { ...ctx, now: T0 + 60_000 });
    expect(soon.status).toBe('cache-hit');
    const later = await cachedLanguages(partialFs, partial, {
      ...ctx,
      now: T0 + LANGUAGES_PARTIAL_TTL_MS,
    });
    expect(later.status).toBe('refreshed');
    expect(partialCalls).toBe(2);

    const fullFs = createMemoryFs();
    await cachedLanguages(fullFs, async () => result('complete'), ctx);
    const full = await cachedLanguages(fullFs, async () => result('complete'), {
      ...ctx,
      now: T0 + LANGUAGES_PARTIAL_TTL_MS,
    });
    expect(full.status).toBe('cache-hit');
  });

  it('a provider that throws is a failed refresh and writes nothing', async () => {
    const fs = createMemoryFs();
    const r = await cachedLanguages(
      fs,
      async () => {
        throw new Error('boom');
      },
      ctx,
    );
    expect(r.status).toBe('refresh-failed');
    expect(fs.files.has('indexes/languages.json')).toBe(false);
  });
});
