import type { SourceId } from '@byetevinn/contracts';

export interface Coverage {
  source: SourceId;
  status: 'complete' | 'partial' | 'unavailable';
  from: string | null;
  to: string | null;
  /** Scope restrictions that remain even when `complete` (e.g. default branch only). */
  limits?: ReadonlyArray<'default-branch-only' | 'official-scope-unverified'>;
}

export type Level = 'full' | 'partial' | 'none';
const RANK: Record<Level, number> = { none: 0, partial: 1, full: 2 };

/** How well one source covers [start, end] (end clamped to today by the caller). */
export function coverLevel(c: Coverage | undefined, start: string, end: string): Level {
  if (!c || c.status === 'unavailable' || c.from === null || c.to === null) return 'none';
  if (c.to < start || c.from > end) return 'none';
  return c.from <= start && c.to >= end && c.status === 'complete' ? 'full' : 'partial';
}

/** Weakest coverage over all sources a metric depends on. */
export function combined(
  coverage: readonly Coverage[],
  sources: readonly SourceId[],
  start: string,
  end: string,
): Level {
  let worst: Level = 'full';
  for (const s of sources) {
    const level = coverLevel(
      coverage.find((c) => c.source === s),
      start,
      end,
    );
    if (RANK[level] < RANK[worst]) worst = level;
  }
  return worst;
}

/** Sources each metric depends on; activity metrics need every observed source. */
export const ACTIVITY_SOURCES: readonly SourceId[] = ['commits', 'prs', 'issues', 'reviews'];
