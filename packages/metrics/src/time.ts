import { localDate } from '@byetevinn/contracts';
/**
 * Day semantics: timestamps stay UTC; a "day" is the America/Sao_Paulo calendar day under the real
 * IANA rules (historical DST included), so a day may last 23 or 25 hours on transition days. The official
 * GitHub calendar already provides plain dates and is used verbatim, never reinterpreted as UTC.
 * Day boundaries are inclusive dates; a month/year spans its first to last day; the current day is
 * open (partial) until it ends; future periods hold no data.
 */
const DAY_MS = 86_400_000;

export const spDay = (utcIso: string): string => localDate(utcIso);

export const addDays = (date: string, n: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;

export const monthOf = (date: string): string => date.slice(0, 7);

export function lastDayOfMonth(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
