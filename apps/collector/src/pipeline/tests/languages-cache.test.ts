import { describe, expect, it } from 'vitest';
import type { PublicDataset } from '@byetevinn/contracts';
import { createMemoryFs } from '@byetevinn/storage';
import { cachedLanguages, LANGUAGES_TTL_MS } from '../languages-cache.js';
import { runPipeline } from '../pipeline.js';
import { simulatedCollector } from '../../collectors/simulation/simulate.js';
import type { CollectRequest, CollectResult, Collector, Gap } from '../../collectors/types.js';
import { SRC, T0, approved, cfg, ids } from '../../../tests/helpers/pipeline-testkit.js';

const LANG_SAMPLE: PublicDataset['languages'] = [
  { basis: 'repository-bytes', language: 'TypeScript', percent: 80 },
  { basis: 'repository-bytes', language: 'Shell', percent: 20 },
];
const LANG_OK = {
  items: LANG_SAMPLE,
  coverage: {
    source: 'languages' as const,
    status: 'complete' as const,
    from: '2026-02-18',
    to: '2026-03-10',
  },
};

describe('F26: language cache is bound to authorization, scope and methodology', () => {
  const baseCtx = {
    now: T0,
    ttl: LANGUAGES_TTL_MS,
    authFingerprint: 'fp-1',
    methodologyVersion: 'm1',
    scope: 'scope-1',
  };

  it('hits cache when authorization, scope, methodology and TTL match', async () => {
    const fs = createMemoryFs();
    let calls = 0;
    const provider = async () => {
      calls++;
      return LANG_OK;
    };
    const first = await cachedLanguages(fs, provider, baseCtx);
    expect(first.status).toBe('refreshed');
    expect(first.value).toEqual(LANG_OK);
    const second = await cachedLanguages(fs, provider, {
      ...baseCtx,
      now: T0 + 5 * 3_600_000,
    });
    expect(second.status).toBe('cache-hit');
    expect(second.value).toEqual(LANG_OK);
    expect(calls).toBe(1);
  });

  it('refreshes when TTL expires (6 hours)', async () => {
    const fs = createMemoryFs();
    let calls = 0;
    const provider = async () => {
      calls++;
      return LANG_OK;
    };
    await cachedLanguages(fs, provider, baseCtx);
    const expired = await cachedLanguages(fs, provider, {
      ...baseCtx,
      now: T0 + LANGUAGES_TTL_MS,
    });
    expect(expired.status).toBe('refreshed');
    expect(calls).toBe(2);
  });

  it.each([
    ['authorization fingerprint revoked/changed', { authFingerprint: 'fp-2' }],
    ['scope changed (source added/removed or visibility changed)', { scope: 'scope-2' }],
    ['methodology changed', { methodologyVersion: 'm2' }],
  ])('invalidates immediately within TTL on %s', async (_label, override) => {
    const fs = createMemoryFs();
    let calls = 0;
    const provider = async () => {
      calls++;
      return {
        ...LANG_OK,
        items: [{ basis: 'repository-bytes' as const, language: 'Python' as const, percent: 100 }],
      };
    };
    await cachedLanguages(fs, provider, baseCtx);
    const next = await cachedLanguages(fs, provider, {
      ...baseCtx,
      now: T0 + 60_000,
      ...override,
    });
    expect(next.status).toBe('refreshed');
    expect(next.invalidated).toBe(true);
    expect(calls).toBe(2);
    expect(next.value?.items[0]?.language).toBe('Python');
  });

  it('rejects corrupted or schema-invalid cache without reusing it', async () => {
    const fs = createMemoryFs();
    await fs.writeAtomic('indexes/languages.json', '{corrupt-json');
    const r1 = await cachedLanguages(fs, async () => LANG_OK, baseCtx);
    expect(r1.status).toBe('refreshed');
    expect(r1.invalidated).toBe(true);

    await fs.writeAtomic(
      'indexes/languages.json',
      JSON.stringify({ version: 1, at: T0, authFingerprint: 'fp-1', value: 'bad' }),
    );
    const r2 = await cachedLanguages(fs, async () => LANG_OK, baseCtx);
    expect(r2.status).toBe('refreshed');
    expect(r2.invalidated).toBe(true);
  });

  it('deletes stale cache and returns null when refresh fails after revocation', async () => {
    const fs = createMemoryFs();
    await cachedLanguages(fs, async () => LANG_OK, baseCtx);
    const failed = await cachedLanguages(
      fs,
      async () => {
        throw new Error('upstream-down');
      },
      { ...baseCtx, now: T0 + 60_000, authFingerprint: 'fp-revoked' },
    );
    expect(failed.status).toBe('invalidated-refresh-failed');
    expect(failed.value).toBeNull();
    expect(fs.files.has('indexes/languages.json')).toBe(false);
  });
});

describe('F31: sync status incorporates languages refresh and prior gaps', () => {
  it('marks sync partial and preserves lastFullSyncAt when scheduled languages refresh fails', async () => {
    const fs = createMemoryFs();
    const ok = await runPipeline(
      cfg(fs, {
        languagesProvider: async () => LANG_OK,
      }),
    );
    expect(ok.exitCode).toBe(0);
    expect(ok.languagesStatus).toBe('refreshed');
    const firstFullAt = approved(fs).sync.lastFullSyncAt;
    expect(firstFullAt).not.toBeNull();

    // Within TTL, cache is reused cleanly
    const cached = await runPipeline(
      cfg(fs, {
        now: () => T0 + 3_600_000,
        languagesProvider: async () => {
          throw new Error('should-not-run');
        },
      }),
    );
    expect(cached.exitCode).toBe(0);
    expect(cached.languagesStatus).toBe('cache-hit');
    const cachedFullAt = approved(fs).sync.lastFullSyncAt;
    expect(cachedFullAt).toBe(new Date(T0 + 3_600_000).toISOString());

    // After TTL, refresh fails -> must be partial (exitCode 2), must NOT advance lastFullSyncAt
    const failed = await runPipeline(
      cfg(fs, {
        now: () => T0 + 7 * 3_600_000,
        languagesProvider: async () => {
          throw new Error('rate-limited');
        },
      }),
    );
    expect(failed.exitCode).toBe(2);
    expect(failed.languagesStatus).toBe('refresh-failed');
    expect(failed.codes).toContain('refresh-failed');
    const pub = approved(fs);
    expect(pub.sync.state).toBe('partial');
    expect(pub.sync.lastFullSyncAt).toBe(cachedFullAt);
    expect(pub.sync.lastPartialSyncAt).toBe(new Date(T0 + 7 * 3_600_000).toISOString());
    expect(pub.languages).toEqual([]);
  });

  it('never advances lastFullSyncAt when prior unresolved gaps exist', async () => {
    const fs = createMemoryFs();
    const gappy = (gaps: Gap[]): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r: CollectRequest): Promise<CollectResult> {
          const res = await inner.collect(r);
          return { ...res, gaps: [...res.gaps, ...gaps] };
        },
      };
    };
    const one = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
    };
    await runPipeline(
      cfg(fs, {
        ...one,
        collectors: [
          gappy([{ from: '2025-01-01T00:00:00Z', to: '2025-01-02T00:00:00Z', reason: 'old-gap' }]),
        ],
      }),
    );
    const second = await runPipeline(
      cfg(fs, {
        ...one,
        collectors: [gappy([])],
        now: () => T0 + 86_400_000,
        initialDays: 5,
      }),
    );
    expect(second.exitCode).toBe(2);
    expect(approved(fs).sync.state).toBe('partial');
    expect(approved(fs).sync.lastFullSyncAt).toBeNull();
  });

  it('never leaks old scope languages after authorization change when refresh fails', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs, { languagesProvider: async () => LANG_OK }));
    const next = await runPipeline(
      cfg(fs, {
        now: () => T0 + 60_000,
        authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) },
        languagesProvider: async () => {
          throw new Error('fail');
        },
      }),
    );
    expect(next.exitCode).toBe(2);
    expect(next.languagesStatus).toBe('invalidated-refresh-failed');
    expect(approved(fs).languages).toEqual([]);
  });
});
