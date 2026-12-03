export interface DayRange {
  /** Inclusive UTC dates, `YYYY-MM-DD`. */
  from: string;
  to: string;
}

/** Inclusive range in epoch milliseconds, aligned to whole seconds. */
export interface TimeRange {
  fromMs: number;
  toMs: number;
}

const SECOND = 1000;

export function toTimeRange(r: DayRange): TimeRange {
  return { fromMs: Date.parse(`${r.from}T00:00:00Z`), toMs: Date.parse(`${r.to}T23:59:59Z`) };
}

export const iso = (ms: number): string => new Date(ms).toISOString().replace('.000Z', 'Z');

export const formatRange = (r: TimeRange): string => `${iso(r.fromMs)}..${iso(r.toMs)}`;

/** Halves a range with no gap and no overlap; null when it is already one second wide. */
export function splitTimeRange(r: TimeRange): [TimeRange, TimeRange] | null {
  if (r.toMs - r.fromMs < SECOND) return null;
  const mid = r.fromMs + Math.floor((r.toMs - r.fromMs) / 2 / SECOND) * SECOND;
  return [
    { fromMs: r.fromMs, toMs: mid },
    { fromMs: mid + SECOND, toMs: r.toMs },
  ];
}

export function validateDayRange(r: DayRange): TimeRange {
  const t = toTimeRange(r);
  if (Number.isNaN(t.fromMs) || Number.isNaN(t.toMs) || t.fromMs > t.toMs) {
    throw new RangeError('Invalid search range');
  }
  return t;
}
