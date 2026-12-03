import type { PublicDataset } from '@byetevinn/contracts';
import type { Coverage } from '@byetevinn/metrics';
import type { StateFs } from '@byetevinn/storage';

export const LANGUAGES_TTL_MS = 6 * 3_600_000;
const LANG_CACHE = 'indexes/languages.json';

type LangResult = { items: PublicDataset['languages']; coverage: Coverage };

/** Serves the cached language distribution until it is older than the TTL; a failed refresh keeps no stale claim of freshness. */
export async function cachedLanguages(
  fs: StateFs,
  provider: () => Promise<LangResult>,
  now: number,
  ttl: number,
): Promise<LangResult | null> {
  const raw = await fs.read(LANG_CACHE);
  try {
    const c = raw === null ? null : (JSON.parse(raw) as { at: number; value: LangResult });
    if (c && Number.isFinite(c.at) && now - c.at >= 0 && now - c.at < ttl) return c.value;
  } catch {
    /* unreadable cache: refresh */
  }
  try {
    const value = await provider();
    await fs.writeAtomic(LANG_CACHE, JSON.stringify({ at: now, value }));
    return value;
  } catch {
    return null; // an optional category never fails the run; languages stay unavailable
  }
}
