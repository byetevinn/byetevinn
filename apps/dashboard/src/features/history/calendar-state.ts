import type { PublicDataset } from '@byetevinn/contracts';

export type DayKind =
  'active' | 'none-observed' | 'partial' | 'no-coverage' | 'unavailable' | 'suppressed' | 'future';

export interface CalendarDay {
  date: string;
  kind: DayKind;
  value: number | null;
}

type Rec = PublicDataset['periods'][number];

/**
 * Day state from the dataset's own activity definition (`activeDays`; commits only as a documented
 * fallback when the dataset carries no `activeDays` for daily cells). Zero observed, partial,
 * unavailable, suppressed and future are all different things and never share a state.
 */
export function calendarDays(dataset: PublicDataset): {
  days: CalendarDay[];
  basis: 'activeDays' | 'commitsObserved';
} {
  const dayRecs = dataset.periods.filter(
    (p): p is Rec & { period: { granularity: 'day'; date: string } } =>
      p.period.granularity === 'day',
  );
  const basis = dayRecs.some((d) => d.metrics.activeDays !== undefined)
    ? 'activeDays'
    : 'commitsObserved';
  const days = dayRecs
    .map((rec): CalendarDay => {
      const date = rec.period.date;
      if (rec.state === 'future') return { date, kind: 'future', value: null };
      const m = rec.metrics[basis];
      if (!m) return { date, kind: 'no-coverage', value: null };
      if (m.status === 'suppressed') return { date, kind: 'suppressed', value: null };
      if (m.status === 'unavailable' || m.status === 'future' || m.value === null)
        return { date, kind: 'unavailable', value: null };
      if (m.status === 'partial' || m.status === 'incomplete' || rec.state === 'partial')
        return { date, kind: 'partial', value: m.value };
      return { date, kind: m.value > 0 ? 'active' : 'none-observed', value: m.value };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  return { days, basis };
}
