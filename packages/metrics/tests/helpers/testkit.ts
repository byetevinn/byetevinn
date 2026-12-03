import type { EventLike } from '../../src/aggregation/buckets.js';

/** Deterministic PRNG so synthetic datasets are reproducible. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let counter = 0;
export const ev = (
  kind: EventLike['kind'],
  occurredAt: string,
  extra: Partial<EventLike> = {},
  sourceId = 's1',
): EventLike => ({
  id: `${kind}:${sourceId}:${++counter}`,
  kind,
  occurredAt,
  updatedAt: occurredAt,
  sourceId,
  ...extra,
});

const KINDS: EventLike['kind'][] = [
  'commit.authored',
  'pr.created',
  'pr.merged.authored',
  'pr.merged.by-me',
  'issue.created',
  'issue.closed.authored',
  'review.submitted',
  'pr.closed-unmerged.authored',
];

/** `n` synthetic events over [startMs, startMs + spanDays). Merge events carry cohort data. */
export function synthetic(
  n: number,
  seed: number,
  startMs: number,
  spanDays: number,
  sourceId = 's1',
): EventLike[] {
  const r = rng(seed);
  const out: EventLike[] = [];
  for (let i = 0; i < n; i++) {
    const kind = KINDS[Math.floor(r() * KINDS.length)]!;
    const at = new Date(startMs + Math.floor(r() * spanDays * 86_400_000));
    const iso = at.toISOString().replace(/\.\d{3}Z$/, 'Z');
    const extra: Partial<EventLike> = {};
    if (kind === 'commit.authored') {
      const rawAdded = Math.floor(r() * 200);
      const rawRemoved = Math.floor(r() * 100);
      extra.code = {
        rawAdded,
        rawRemoved,
        adjAdded: Math.floor(rawAdded * 0.8),
        adjRemoved: Math.floor(rawRemoved * 0.9),
      };
    }
    if (kind === 'pr.merged.authored') {
      const cycle = Math.floor(r() * 3 * 86_400);
      extra.cycleSeconds = cycle;
    }
    if (kind === 'pr.created' && r() < 0.5) {
      extra.mergedAt = new Date(at.getTime() + Math.floor(r() * 3 * 86_400_000))
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
    }
    out.push({
      id: `${kind}:${sourceId}:${seed}-${i}`,
      kind,
      occurredAt: iso,
      updatedAt: iso,
      sourceId,
      ...extra,
    });
  }
  return out;
}
