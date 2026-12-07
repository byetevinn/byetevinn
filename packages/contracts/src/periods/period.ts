import { z } from 'zod';
import { DateString, MonthString } from './dates.js';

export const PeriodSchema = z.discriminatedUnion('granularity', [
  z.object({ granularity: z.literal('day'), date: DateString }).strict(),
  z.object({ granularity: z.literal('month'), month: MonthString }).strict(),
  z.object({ granularity: z.literal('year'), year: z.number().int().min(2000).max(2200) }).strict(),
  z
    .object({
      granularity: z.literal('rolling'),
      days: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]),
      asOf: DateString,
    })
    .strict(),
  z.object({ granularity: z.literal('custom'), from: DateString, to: DateString }).strict(),
  z.object({ granularity: z.literal('history'), from: DateString.nullable() }).strict(),
]);

export type Period = z.infer<typeof PeriodSchema>;

export function periodKey(p: Period): string {
  switch (p.granularity) {
    case 'day':
      return `day:${p.date}`;
    case 'month':
      return `month:${p.month}`;
    case 'year':
      return `year:${p.year}`;
    case 'rolling':
      return `rolling:${p.days}:${p.asOf}`;
    case 'custom':
      return `custom:${p.from}:${p.to}`;
    case 'history':
      return 'history';
  }
}
