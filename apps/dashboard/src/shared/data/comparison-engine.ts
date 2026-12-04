import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import type { CompareOutcome, CompareSide } from './compare-selection.js';
import type { SeriesPoint } from './metrics-helpers.js';
import {
  dayCount,
  intervalOfKey,
  isRealDate,
  selectSeries,
  type SeriesGranularity,
} from './range-selection.js';
import { seriesStats } from './series-stats.js';

/** One relative position of the comparison: the A and B points that occupy the same offset. */
export interface AlignedRow {
  /** Zero-based offset from the start of each interval, in units of the comparison granularity. */
  index: number;
  a: SeriesPoint | null;
  b: SeriesPoint | null;
}

export type RatioNote = 'zero_base' | 'negative_base' | null;

export interface ComparisonSummary {
  /** Calendar days of each side; only known when the side is exactly covered by complete periods. */
  days: { a: number | null; b: number | null };
  /** A − B over the real totals (any duration); null unless both totals exist and the metric adds up. */
  totalDelta: number | null;
  totalRatioPercent: number | null;
  ratioNote: RatioNote;
  durationMismatch: boolean;
  /** A side still contains an open (partial) period: observed values are shown, never compared. */
  openPeriod: boolean;
  /** Per-day normalization: only when both sides are complete, additive and have a known length. */
  avg: { a: number; b: number; delta: number; ratioPercent: number | null } | null;
}

export interface ComparisonModel {
  outcome: CompareOutcome;
  rows: AlignedRow[];
  summary: ComparisonSummary;
}

/** Offset of `start` from `origin` in whole units of the granularity. */
function offset(g: SeriesGranularity, origin: string, start: string): number {
  if (g === 'day') return Math.round(dayCount({ start: origin, end: start })) - 1;
  const [oy, om] = origin.split('-').map(Number) as [number, number];
  const [sy, sm] = start.split('-').map(Number) as [number, number];
  return g === 'year' ? sy - oy : (sy - oy) * 12 + (sm - om);
}

/** Published points of one side, indexed by their real position inside the side interval (gaps stay gaps). */
function sidePoints(
  dataset: PublicDataset,
  metric: MetricId,
  g: SeriesGranularity,
  side: CompareSide,
): Map<number, SeriesPoint> {
  const out = new Map<number, SeriesPoint>();
  const iv = side.interval;
  if (!iv || !isRealDate(iv.start) || !isRealDate(iv.end)) return out;
  const sel = selectSeries(dataset, {
    metric,
    granularity: g,
    range: 'custom',
    year: '',
    month: '',
    from: iv.start,
    to: iv.end,
  });
  for (const p of sel.points) out.set(offset(g, iv.start, intervalOfKey(p.key).start), p);
  return out;
}

export function summarize(
  metric: MetricId,
  o: CompareOutcome,
  rows: readonly AlignedRow[] = [],
): ComparisonSummary {
  const { a, b } = o;
  const additive = seriesStats(metric, []).additive;
  const exact = (s: CompareSide): boolean => s.coverage === 'exact' && s.interval !== null;
  const days = {
    a: exact(a) ? dayCount(a.interval!) : null,
    b: exact(b) ? dayCount(b.interval!) : null,
  };
  const both = additive && a.total !== null && b.total !== null;
  const totalDelta = both ? a.total! - b.total! : null;
  const base = both ? b.total! : null;
  const ratioNote: RatioNote =
    base === null ? null : base === 0 ? 'zero_base' : base < 0 ? 'negative_base' : null;
  const totalRatioPercent =
    totalDelta !== null && base !== null && base > 0 ? (totalDelta / base) * 100 : null;
  let avg: ComparisonSummary['avg'] = null;
  if (both && days.a && days.b) {
    const avgA = a.total! / days.a;
    const avgB = b.total! / days.b;
    avg = {
      a: avgA,
      b: avgB,
      delta: avgA - avgB,
      ratioPercent: avgB > 0 ? ((avgA - avgB) / avgB) * 100 : null,
    };
  }
  return {
    days,
    totalDelta,
    totalRatioPercent,
    ratioNote,
    openPeriod: rows.some((r) => r.a?.state === 'partial' || r.b?.state === 'partial'),
    durationMismatch: days.a !== null && days.b !== null && days.a !== days.b,
    avg,
  };
}

/**
 * Single comparison engine: sides, relative-index alignment and summary all derive from the same
 * outcome, so chart, table, summary panel and export can never disagree. Nothing is pro-rated,
 * invented or reconstructed: missing periods stay `null`.
 */
export function buildComparisonModel(
  dataset: PublicDataset,
  metric: MetricId,
  outcome: CompareOutcome,
): ComparisonModel {
  const g = outcome.granularity;
  const sa = sidePoints(dataset, metric, g, outcome.a);
  const sb = sidePoints(dataset, metric, g, outcome.b);
  const max = Math.max(-1, ...sa.keys(), ...sb.keys());
  const rows: AlignedRow[] = [];
  for (let index = 0; index <= max; index++)
    rows.push({ index, a: sa.get(index) ?? null, b: sb.get(index) ?? null });
  return { outcome, rows, summary: summarize(metric, outcome, rows) };
}
