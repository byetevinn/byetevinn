export interface SyntheticEvent {
  id: string;
  kind: string;
  occurredAt: string;
  sourceId: string;
  updatedAt: string;
}

const KINDS = [
  'pr.created',
  'pr.merged.authored',
  'commit.authored',
  'review.submitted',
  'issue.created',
];

/** Deterministic pseudo-random generator (mulberry32): same seed, same data. */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** SYNTHETIC events spread over `years` years ending 2026-01-01. Never real data. */
export function generate(count: number, years = 8, seed = 1): SyntheticEvent[] {
  const rand = rng(seed);
  const end = Date.parse('2026-01-01T00:00:00Z');
  const span = years * 365 * 86_400_000;
  return Array.from({ length: count }, (_, i) => {
    const t = new Date(end - Math.floor(rand() * span)).toISOString();
    const kind = KINDS[Math.floor(rand() * KINDS.length)] ?? 'commit.authored';
    return {
      id: `${kind}:s${i % 40}:${i}`,
      kind,
      occurredAt: t,
      sourceId: `s${i % 40}`,
      updatedAt: t,
    };
  });
}

export const monthOf = (e: SyntheticEvent): string => e.occurredAt.slice(0, 7);
