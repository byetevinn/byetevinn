import { z } from 'zod';

/** Real calendar date (rejects 2026-02-30), `YYYY-MM-DD`. */
export const DateString = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'invalid_date');

export const MonthString = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const UtcTimestamp = z.iso.datetime();

const TZ = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const HOUR = 3_600_000;
const byHour = new Map<number, string>();

/**
 * Calendar date in the real IANA zone America/Sao_Paulo (historical DST included: offsets of -02:00
 * in summer until 2019, -03:00 otherwise). Zone transitions happen on whole UTC hours, so the date
 * is constant inside a UTC hour and cached per hour. The original UTC timestamp is never altered.
 */
export function localDateOfMs(ms: number): string {
  if (!Number.isFinite(ms)) throw new RangeError('invalid timestamp');
  const hour = Math.floor(ms / HOUR);
  let day = byHour.get(hour);
  if (day === undefined) {
    day = fmt.format(new Date(hour * HOUR));
    if (byHour.size > 400_000) byHour.clear();
    byHour.set(hour, day);
  }
  return day;
}

export const localDate = (utcTimestamp: string): string => localDateOfMs(Date.parse(utcTimestamp));
