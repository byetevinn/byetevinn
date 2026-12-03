import type { PublicDataset } from './schema.js';

/**
 * Inference protection: counts below `minCount` (but above zero) are hidden, since fine-grained
 * small numbers can reveal private activity. Zero observed stays visible.
 */
export function suppressSmallCounts(data: PublicDataset, minCount: number): PublicDataset {
  return {
    ...data,
    periods: data.periods.map((p) => ({
      ...p,
      metrics: Object.fromEntries(
        Object.entries(p.metrics).map(([name, m]) => [
          name,
          m.value !== null && m.value > 0 && m.value < minCount
            ? { status: 'incomplete' as const, value: null, suppressed: true }
            : m,
        ]),
      ),
    })),
  };
}
