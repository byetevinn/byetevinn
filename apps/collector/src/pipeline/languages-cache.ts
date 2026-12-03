import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import type { Coverage } from '@byetevinn/metrics';
import type { StateFs } from '@byetevinn/storage';
import { z } from 'zod';

export const LANGUAGES_TTL_MS = 6 * 3_600_000;
/** A partial distribution is retried sooner than a complete one (never frozen for 6 h). */
export const LANGUAGES_PARTIAL_TTL_MS = 30 * 60_000;
const LANG_CACHE = 'indexes/languages.json';

export type LangResult = { items: PublicDataset['languages']; coverage: Coverage };

export interface LangCacheContext {
  now: number;
  ttl: number;
  authFingerprint: string;
  methodologyVersion: string;
  scope: string;
}

export type LangCacheStatus =
  'not-scheduled' | 'cache-hit' | 'refreshed' | 'refresh-failed' | 'invalidated-refresh-failed';

export interface LangCacheResult {
  status: LangCacheStatus;
  value: LangResult | null;
  invalidated: boolean;
}

const CoverageSchema = z.object({
  source: z.literal('languages'),
  status: z.enum(['complete', 'partial', 'unavailable']),
  from: z.string().nullable(),
  to: z.string().nullable(),
  limits: z.array(z.enum(['default-branch-only', 'official-scope-unverified'])).optional(),
});

const LangCacheSchema = z.object({
  version: z.literal(1),
  at: z.number().finite(),
  authFingerprint: z.string().min(1),
  methodologyVersion: z.string().min(1),
  scope: z.string().min(1),
  /** Effective lifetime of THIS entry (shorter than the default when coverage was partial). */
  ttl: z.number().positive().optional(),
  value: z.object({
    items: PublicDatasetSchema.shape.languages,
    coverage: CoverageSchema,
  }),
});

/** Removes any persisted language cache (e.g. when authorization or disclosure scope is revoked). */
export async function invalidateLanguagesCache(fs: StateFs): Promise<void> {
  await fs.remove(LANG_CACHE);
}

/**
 * Serves the cached language distribution only when structure, authorization fingerprint,
 * methodology version, distribution scope, and TTL all match. Any mismatch or corruption
 * invalidates the cache immediately; a failed refresh never reuses stale or unauthorized data.
 */
export async function cachedLanguages(
  fs: StateFs,
  provider: () => Promise<LangResult>,
  ctx: LangCacheContext,
): Promise<LangCacheResult> {
  const raw = await fs.read(LANG_CACHE);
  let invalidated = false;
  if (raw !== null) {
    let parsedJson: unknown = null;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      invalidated = true;
    }
    const parsed = parsedJson !== null ? LangCacheSchema.safeParse(parsedJson) : null;
    if (
      parsed?.success &&
      parsed.data.authFingerprint === ctx.authFingerprint &&
      parsed.data.methodologyVersion === ctx.methodologyVersion &&
      parsed.data.scope === ctx.scope
    ) {
      const age = ctx.now - parsed.data.at;
      if (age >= 0 && age < Math.min(ctx.ttl, parsed.data.ttl ?? ctx.ttl)) {
        const cov = parsed.data.value.coverage;
        return {
          status: 'cache-hit',
          value: {
            items: parsed.data.value.items,
            coverage: {
              source: cov.source,
              status: cov.status,
              from: cov.from,
              to: cov.to,
              ...(cov.limits !== undefined && { limits: cov.limits }),
            },
          },
          invalidated: false,
        };
      }
    } else {
      invalidated = true;
      await invalidateLanguagesCache(fs);
    }
  }
  try {
    const value = await provider();
    // A provider that answers "nothing could be read" did not refresh anything: it is a failed
    // refresh (never cached as a success, retried on the next run, stale data never reused).
    if (value.coverage.status === 'unavailable')
      return {
        status: invalidated ? 'invalidated-refresh-failed' : 'refresh-failed',
        value: null,
        invalidated,
      };
    await fs.writeAtomic(
      LANG_CACHE,
      JSON.stringify({
        version: 1,
        at: ctx.now,
        authFingerprint: ctx.authFingerprint,
        methodologyVersion: ctx.methodologyVersion,
        scope: ctx.scope,
        ...(value.coverage.status === 'partial' && {
          ttl: Math.min(ctx.ttl, LANGUAGES_PARTIAL_TTL_MS),
        }),
        value,
      }),
    );
    return { status: 'refreshed', value, invalidated };
  } catch {
    return {
      status: invalidated ? 'invalidated-refresh-failed' : 'refresh-failed',
      value: null,
      invalidated,
    };
  }
}

/** Builds a deterministic distribution scope key for the language cache. */
export function languageScope(
  owner: string,
  dataScope: PublicDataset['dataScope'],
  sources: ReadonlyArray<{ id: string; kinds: readonly string[] }>,
  disclose: ReadonlySet<string>,
): string {
  const ids = sources
    .filter((s) => s.kinds.includes('languages') && disclose.has(s.id))
    .map((s) => s.id)
    .sort();
  return JSON.stringify({ owner, dataScope, sources: ids });
}
