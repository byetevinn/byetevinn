import { LANGUAGES, type PublicDataset } from '@byetevinn/contracts';
import type { DayBucket } from '../aggregation/buckets.js';

/**
 * Languages of the AUTHORED changes (adjusted added + removed lines per file language), over the
 * collected history. The denominator includes files without a determinable language and languages
 * outside the publishable catalog, so shares stay honest (they may sum to less than 100). Not
 * published when any commit lacks line statistics (coverage would be incomplete) and never mixed
 * with repository bytes.
 */
export function changeLanguages(days: ReadonlyMap<string, DayBucket>): PublicDataset['languages'] {
  const totals = new Map<string, number>();
  let unclassified = 0;
  for (const d of days.values()) {
    if (d.commits - (d.commitsCodeExcluded ?? 0) !== d.commitsWithCode) return [];
    unclassified += d.unclassifiedLines;
    for (const [lang, n] of Object.entries(d.langLines))
      totals.set(lang, (totals.get(lang) ?? 0) + n);
  }
  const sum = unclassified + [...totals.values()].reduce((a, b) => a + b, 0);
  if (sum === 0) return [];
  const allowed = new Set<string>(LANGUAGES);
  return [...totals.entries()]
    .filter(([l, n]) => allowed.has(l) && n > 0)
    .map(([language, n]) => ({
      basis: 'observed-changes' as const,
      language: language as (typeof LANGUAGES)[number],
      // Floored to one decimal so rounding can never push the total above 100.
      percent: Math.floor((n / sum) * 1000) / 10,
    }))
    .sort((a, b) => b.percent - a.percent || a.language.localeCompare(b.language));
}
