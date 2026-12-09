import {
  RECORDABLE,
  MAX_TIE_PERIODS,
  type MetricId,
  type PublicRecord,
} from '@byetevinn/contracts';
import { CODE_METRICS, rawValue, sourcesOf, sumRange, type Ctx } from '../indicators/cells.js';
import { combined } from '../aggregation/coverage.js';
import { addDays, lastDayOfMonth, monthOf } from '../periods/time.js';
import { runsIn } from '../indicators/streaks.js';

interface Candidate {
  label: string;
  value: number;
}

function months(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthOf(from); m <= monthOf(to); m = monthOf(addDays(`${m}-01`, 32))) out.push(m);
  return out;
}

function candidates(
  id: MetricId,
  ctx: Ctx,
  g: 'day' | 'month' | 'year',
  start: string,
  end: string,
): Candidate[] {
  const out: Candidate[] = [];
  if (g === 'day') {
    for (const k of ctx.keys) {
      if (k < start || k > end) continue;
      out.push({ label: k, value: rawValue(id, ctx, k, k, sumRange(ctx, k, k))! });
    }
    return out;
  }
  const spans: Array<[string, string, string]> =
    g === 'month'
      ? months(start, end).map((m) => [m, `${m}-01`, lastDayOfMonth(m)])
      : Array.from({ length: Number(end.slice(0, 4)) - Number(start.slice(0, 4)) + 1 }, (_, i) => {
          const y = String(Number(start.slice(0, 4)) + i);
          return [y, `${y}-01-01`, `${y}-12-31`];
        });
  for (const [label, s, e] of spans) {
    if (s < start || e > end) continue; // only periods fully inside the covered, closed range
    out.push({ label, value: rawValue(id, ctx, s, e, sumRange(ctx, s, e))! });
  }
  return out;
}

function topOf(cs: Candidate[]): { value: number; labels: string[] } | null {
  if (cs.length === 0) return null;
  const value = Math.max(...cs.map((c) => c.value));
  return {
    value,
    labels: cs
      .filter((c) => c.value === value)
      .map((c) => c.label)
      .sort(),
  };
}

/**
 * Records are recomputed from the current day buckets, so corrected or removed events and changed
 * coverage can never leave a stale record behind. Only closed periods inside the covered range
 * compete; coverage that is not full yields `incomplete`, never a "career" record. Ties: all tied
 * periods are listed ascending (earliest 10), `tieCount` is the total. Positive values only.
 */
export function buildRecords(
  ctx: Ctx,
  windows: ReadonlyArray<{ kind: 'history' } | { kind: 'year'; year: number }>,
): PublicRecord[] {
  const yesterday = addDays(ctx.today, -1);
  const records: PublicRecord[] = [];
  for (const window of windows) {
    const wStart = window.kind === 'year' ? `${window.year}-01-01` : '0000-01-01';
    const wEnd = window.kind === 'year' ? `${window.year}-12-31` : yesterday;
    const end = wEnd > yesterday ? yesterday : wEnd;
    for (const id of RECORDABLE) {
      const srcs = ctx.coverage.filter(
        (c) => sourcesOf(id).includes(c.source) && c.status !== 'unavailable' && c.from && c.to,
      );
      if (srcs.length < sourcesOf(id).length) continue;
      const from = srcs.map((c) => c.from!).reduce((a, b) => (a > b ? a : b));
      const to = srcs.map((c) => c.to!).reduce((a, b) => (a < b ? a : b));
      const start = from > wStart ? from : wStart;
      const stop = to < end ? to : end;
      if (start > stop) continue;
      const level = combined(ctx.coverage, sourcesOf(id), start, stop);
      // A day with commits lacking line statistics makes code records lower bounds, never complete.
      const codeGap =
        CODE_METRICS.has(id) &&
        ctx.keys.some((k) => {
          const d = ctx.days.get(k)!;
          return (
            k >= start &&
            k <= stop &&
            d.commits - (d.commitsCodeExcluded ?? 0) !== d.commitsWithCode
          );
        });
      const complete =
        !codeGap &&
        level === 'full' &&
        start === (window.kind === 'year' ? wStart : from) &&
        stop === end;
      const base = {
        metric: id,
        window,
        status: complete ? ('observed' as const) : ('incomplete' as const),
        coverage: { from: start, to: stop, complete },
      };
      const push = (
        granularity: PublicRecord['granularity'],
        value: number,
        labels: string[],
      ): void => {
        records.push({
          ...base,
          granularity,
          value,
          periods: labels.slice(0, MAX_TIE_PERIODS),
          tieCount: labels.length,
        });
      };
      if (id === 'longestStreak') {
        const runs = runsIn(ctx.activeSorted, start, stop);
        const best = Math.max(0, ...runs.map((r) => r.length));
        if (best > 0)
          push(
            'streak',
            best,
            runs.filter((r) => r.length === best).map((r) => `${r.from}..${r.to}`),
          );
        continue;
      }
      const grans: Array<'day' | 'month' | 'year'> =
        window.kind === 'year' ? ['day', 'month'] : ['day', 'month', 'year'];
      for (const g of grans) {
        const top = topOf(candidates(id, ctx, g, start, stop));
        if (top && (top.value > 0 || id === 'netGrowth')) push(g, top.value, top.labels);
      }
    }
  }
  return records;
}
