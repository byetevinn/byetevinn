import type { EventKind, NormalizedEvent } from '@byetevinn/collection';
import type { CollectRequest, CollectResult, Collector } from '../types.js';

const DAY_MS = 86_400_000;
const PAGE = 100;
const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hash = (s: string): number =>
  [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const KINDS: Record<string, readonly EventKind[]> = {
  commits: ['commit.authored'],
  prs: ['pr.created', 'pr.merged.authored', 'pr.closed-unmerged.authored'],
  issues: ['issue.created', 'issue.closed.authored'],
  reviews: ['review.submitted'],
};

/** Deterministic events of one day for one source: a pure function of (source, day, kinds). */
export function simulatedDay(
  sourceId: string,
  dayMs: number,
  kinds: readonly EventKind[],
): NormalizedEvent[] {
  const r = mulberry(hash(`${sourceId}:${dayMs}`));
  const n = Math.floor(r() * 5);
  const out: NormalizedEvent[] = [];
  for (let i = 0; i < n; i++) {
    const kind = kinds[Math.floor(r() * kinds.length)]!;
    const at = iso(dayMs + 3 * 3_600_000 + Math.floor(r() * 20 * 3_600_000));
    const e: NormalizedEvent = {
      id: `${kind}:${sourceId}:${dayMs / DAY_MS}-${i}`,
      kind,
      occurredAt: at,
      updatedAt: at,
      sourceId,
    };
    if (kind === 'commit.authored') {
      const rawAdded = Math.floor(r() * 120);
      const rawRemoved = Math.floor(r() * 60);
      e.code = {
        rawAdded,
        rawRemoved,
        adjAdded: Math.floor(rawAdded * 0.8),
        adjRemoved: Math.floor(rawRemoved * 0.9),
      };
    }
    if (kind === 'pr.created' && r() < 0.6)
      e.mergedAt = iso(Date.parse(at) + Math.floor(r() * 3 * DAY_MS));
    if (kind === 'pr.merged.authored') e.cycleSeconds = Math.floor(r() * 3 * 86_400);
    out.push(e);
  }
  return out;
}

/** Synthetic collector for `--fixtures`, tests and benchmarks. Never touches the network. */
export function simulatedCollector(kind: 'commits' | 'prs' | 'issues' | 'reviews'): Collector {
  const kinds = KINDS[kind]!;
  return {
    name: `sim-${kind}`,
    kind,
    kinds,
    async collect(req: CollectRequest): Promise<CollectResult> {
      const from = Date.parse(req.window.from);
      const to = Date.parse(req.window.to);
      const first = Math.floor((from - 3 * 3_600_000) / DAY_MS) * DAY_MS + 3 * 3_600_000;
      const all: NormalizedEvent[] = [];
      for (let d = first; d <= to; d += DAY_MS) {
        for (const e of simulatedDay(req.sourceId, d - 3 * 3_600_000, kinds)) {
          const t = Date.parse(e.occurredAt);
          if (t >= from && t <= to) all.push(e);
        }
      }
      const offset = req.cursor === null ? 0 : Number(req.cursor);
      const page = all.slice(offset, offset + PAGE);
      req.budget.spend(1);
      const next = offset + PAGE < all.length ? String(offset + PAGE) : null;
      return { events: page, remove: [], cursor: next, gaps: [] };
    },
  };
}
