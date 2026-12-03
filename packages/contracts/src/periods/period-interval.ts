import type { Period } from './period.js';

const MIN_DATE = '0000-01-01';
const MAX_DATE = '9999-12-31';

export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

const lastOfMonth = (month: string): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;

/** Inclusive calendar-date interval covered by a period (history without `from` is unbounded). */
export function periodInterval(p: Period): { start: string; end: string } {
  switch (p.granularity) {
    case 'day':
      return { start: p.date, end: p.date };
    case 'month':
      return { start: `${p.month}-01`, end: lastOfMonth(p.month) };
    case 'year':
      return { start: `${p.year}-01-01`, end: `${p.year}-12-31` };
    case 'rolling':
      return { start: addDays(p.asOf, 1 - p.days), end: p.asOf };
    case 'custom':
      return { start: p.from, end: p.to };
    case 'history':
      return { start: p.from ?? MIN_DATE, end: MAX_DATE };
  }
}
