import { z } from 'zod';

/** Real calendar date (rejects 2026-02-30), `YYYY-MM-DD`. */
export const DateString = z.string().refine((s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}, 'invalid_date');

export const MonthString = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const UtcTimestamp = z.iso.datetime();

/** Brazil has had no DST since 2019: America/Sao_Paulo is a fixed UTC-03:00 offset for "today". */
export const localDate = (utcTimestamp: string): string =>
  new Date(Date.parse(utcTimestamp) - 3 * 3_600_000).toISOString().slice(0, 10);
