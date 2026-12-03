import {
  periodInterval,
  periodKey,
  type MetricId,
  type MetricValue,
  type PublicDataset,
} from '@byetevinn/contracts';
import { daysBetween } from '../periods/time.js';

type Cell = { period: PublicDataset['periods'][number]; value: MetricValue | undefined };

export type Comparison =
  | { kind: 'comparable'; delta: number; ratio: number | null; durationDays: number }
  | {
      kind: 'incomparable';
      reason:
        | 'missing-period'
        | 'not-observed'
        | 'partial-period'
        | 'different-duration'
        | 'future-period'
        | 'not-a-count';
    };

const exact = (v: MetricValue | undefined): number | null =>
  v !== undefined && (v.status === 'observed' || v.status === 'zero') ? v.value : null;

const cell = (d: PublicDataset, metric: MetricId, key: string): Cell | null => {
  const period = d.periods.find((p) => periodKey(p.period) === key);
  return period ? { period, value: period.metrics[metric] } : null;
};

/** Calendar days a period spans (history is open-ended and never comparable by duration). */
function duration(p: PublicDataset['periods'][number]['period']): number | null {
  if (p.granularity === 'history') return null;
  const { start, end } = periodInterval(p);
  return daysBetween(start, end);
}

/**
 * Compares two APPROVED cells of the same metric. Only fully observed values of complete periods of
 * the same duration are comparable; anything else says why it is not, instead of showing a number.
 * The ratio is absent when the previous value is zero (no division by zero, no invented percentage).
 * Works only on what the gate approved: a suppressed or unavailable cell is never inferred.
 */
export function comparePeriods(
  d: PublicDataset,
  metric: MetricId,
  currentKey: string,
  previousKey: string,
): Comparison {
  const [a, b] = [cell(d, metric, currentKey), cell(d, metric, previousKey)];
  if (!a || !b) return { kind: 'incomparable', reason: 'missing-period' };
  if (a.period.state === 'future' || b.period.state === 'future')
    return { kind: 'incomparable', reason: 'future-period' };
  if (a.period.state === 'partial' || b.period.state === 'partial')
    return { kind: 'incomparable', reason: 'partial-period' };
  const [x, y] = [exact(a.value), exact(b.value)];
  if (x === null || y === null) return { kind: 'incomparable', reason: 'not-observed' };
  const [da, db] = [duration(a.period.period), duration(b.period.period)];
  if (da === null || db === null || da !== db)
    return { kind: 'incomparable', reason: 'different-duration' };
  return { kind: 'comparable', delta: x - y, ratio: y > 0 ? (x - y) / y : null, durationDays: da };
}

export type DayRange =
  | { status: 'ok'; value: number; days: number }
  | {
      status: 'unavailable';
      reason: 'granularity' | 'missing-days' | 'not-observed' | 'inverted' | 'not-additive';
    };

const ADDITIVE_KINDS = new Set(['count', 'signed']);

/**
 * Sum of a metric over an arbitrary date range from the published DAILY cells, only when every day
 * of the range is present and fully observed. Otherwise it is unavailable: a custom filter can
 * never reconstruct hidden cells by differencing, and unknown days are never counted as zero.
 */
export function sumDays(
  d: PublicDataset,
  metric: MetricId,
  from: string,
  to: string,
  kind: string,
): DayRange {
  if (from > to) return { status: 'unavailable', reason: 'inverted' };
  if (!ADDITIVE_KINDS.has(kind)) return { status: 'unavailable', reason: 'not-additive' };
  if (d.granularity.day !== 'available') return { status: 'unavailable', reason: 'granularity' };
  let total = 0;
  let days = 0;
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    const c = cell(d, metric, `day:${date}`);
    if (!c) return { status: 'unavailable', reason: 'missing-days' };
    const v = exact(c.value);
    if (v === null) return { status: 'unavailable', reason: 'not-observed' };
    total += v;
    days++;
  }
  return { status: 'ok', value: total, days };
}
