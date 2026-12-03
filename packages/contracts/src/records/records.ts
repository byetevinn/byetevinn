import { z } from 'zod';
import { isValidValue, METRICS, RECORDABLE } from '../metrics/catalog.js';
import { DateString, MonthString } from '../periods/dates.js';
import { periodInterval } from '../periods/period-interval.js';

/** Ties beyond this are counted (`tieCount`) but not listed: the earliest ones are kept. */
export const MAX_TIE_PERIODS = 10;

export function recordSpan(p: string): { start: string; end: string } {
  if (p.includes('..')) {
    const [start, end] = p.split('..') as [string, string];
    return { start, end };
  }
  if (p.length === 10) return { start: p, end: p };
  return p.length === 7
    ? periodInterval({ granularity: 'month', month: p })
    : periodInterval({ granularity: 'year', year: Number(p) });
}

const Year = z.number().int().min(2000).max(2200);

/**
 * Tie policy (deterministic, documented in docs/data/metrics.md): every tied period is a record
 * holder; `periods` lists them in ascending order, truncated to the earliest MAX_TIE_PERIODS,
 * and `tieCount` is the full number of tied periods.
 */
export const RecordSchema = z
  .object({
    metric: z.enum(RECORDABLE),
    /** Analysis window: one calendar year or the whole collected history. */
    window: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('year'), year: Year }).strict(),
      z.object({ kind: z.literal('history') }).strict(),
    ]),
    /** Granularity of the record itself, independent of the window. */
    granularity: z.enum(['day', 'month', 'year', 'streak']),
    status: z.enum(['observed', 'incomplete', 'unavailable', 'suppressed']),
    value: z.number().finite().nullable(),
    /** `YYYY-MM-DD`, `YYYY-MM`, `YYYY` or (streak) `YYYY-MM-DD..YYYY-MM-DD`, ascending. */
    periods: z.array(z.string()).max(MAX_TIE_PERIODS),
    tieCount: z.number().int().min(0),
    /** Historical coverage backing the record; incomplete coverage can never be `observed`. */
    coverage: z
      .object({ from: DateString.nullable(), to: DateString.nullable(), complete: z.boolean() })
      .strict(),
  })
  .strict()
  .superRefine((r, ctx) => {
    const bad = (message: string, path: Array<string | number> = []): void =>
      void ctx.addIssue({ code: 'custom', message, path });
    if ((r.metric === 'longestStreak') !== (r.granularity === 'streak'))
      bad('record_granularity_mismatch', ['granularity']);
    if (r.granularity === 'year' && r.window.kind !== 'history')
      bad('record_year_in_year_window', ['granularity']);
    const formatOk = (p: string): boolean =>
      r.granularity === 'day'
        ? DateString.safeParse(p).success
        : r.granularity === 'month'
          ? MonthString.safeParse(p).success
          : r.granularity === 'year'
            ? /^\d{4}$/.test(p)
            : /^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/.test(p) &&
              p.split('..').every((d) => DateString.safeParse(d).success) &&
              p.split('..')[0]! <= p.split('..')[1]!;
    r.periods.forEach((p, i) => {
      if (!formatOk(p)) bad('record_period_format', ['periods', i]);
      if (i > 0 && p <= r.periods[i - 1]!) bad('record_periods_unsorted', ['periods', i]);
      if (r.window.kind === 'year' && !p.startsWith(String(r.window.year)))
        bad('record_period_outside_window', ['periods', i]);
    });
    const c = r.coverage;
    if (c.from !== null && c.to !== null && c.from > c.to) bad('range_inverted', ['coverage']);
    if (r.status === 'observed' || r.status === 'incomplete') {
      if (r.value === null || !isValidValue(METRICS[r.metric], r.value))
        bad('value_out_of_range', ['value']);
      if (r.periods.length < 1 || r.tieCount < r.periods.length)
        bad('record_ties_inconsistent', ['tieCount']);
      if (r.tieCount > r.periods.length && r.periods.length < MAX_TIE_PERIODS)
        bad('record_ties_inconsistent', ['tieCount']);
      if (r.status === 'observed' && !c.complete) bad('record_coverage_incomplete', ['status']);
      if (c.from !== null && c.to !== null) {
        for (const p of r.periods) {
          if (!formatOk(p)) continue;
          const span = recordSpan(p);
          if (span.start < c.from || span.end > c.to) bad('record_outside_coverage', ['coverage']);
        }
      }
    } else if (r.value !== null || r.periods.length > 0 || r.tieCount !== 0) {
      bad('record_status_value_mismatch', ['status']);
    }
  });

export type PublicRecord = z.infer<typeof RecordSchema>;

export const recordKey = (r: PublicRecord): string =>
  `${r.metric}|${r.window.kind === 'year' ? r.window.year : 'history'}|${r.granularity}`;
