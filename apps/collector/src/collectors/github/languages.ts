import { z } from 'zod';
import { LANGUAGES, type PublicDataset } from '@byetevinn/contracts';
import type { GithubClient } from '@byetevinn/github-client';
import type { Coverage } from '@byetevinn/metrics';
import { splitName, type GithubRuntimeContext } from './common.js';

/**
 * Languages PRESENT in the disclosed repositories, in bytes (category 1). This is not a measure of
 * personal proficiency and is never mixed with the languages of authored changes. Only the closed
 * allowlist is published; the denominator still counts unlisted languages so shares stay honest.
 */
export async function repositoryLanguages(
  client: GithubClient,
  ctx: GithubRuntimeContext,
  repoIds: readonly string[],
  today: string,
): Promise<{ items: PublicDataset['languages']; coverage: Coverage }> {
  const totals = new Map<string, number>();
  let failed = 0;
  for (const id of repoIds) {
    const name = splitName(ctx.nameOf(id));
    if (!name) {
      failed++;
      continue;
    }
    try {
      const res = await client.rest(
        `/repos/${name[0]}/${name[1]}/languages`,
        undefined,
        z.record(z.string(), z.number()),
      );
      for (const [lang, bytes] of Object.entries(res.data))
        totals.set(lang, (totals.get(lang) ?? 0) + bytes);
    } catch {
      failed++;
    }
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  const allowed = new Set<string>(LANGUAGES);
  const items =
    sum === 0
      ? []
      : [...totals.entries()]
          .filter(([l]) => allowed.has(l))
          .map(([language, bytes]) => ({
            basis: 'repository-bytes' as const,
            language: language as (typeof LANGUAGES)[number],
            percent: Math.round((bytes / sum) * 1000) / 10,
          }))
          .sort((a, b) => b.percent - a.percent || a.language.localeCompare(b.language));
  const coverage: Coverage =
    repoIds.length === 0
      ? { source: 'languages', status: 'unavailable', from: null, to: null }
      : {
          source: 'languages',
          status: failed === 0 ? 'complete' : 'partial',
          from: today,
          to: today,
        };
  return { items, coverage };
}
