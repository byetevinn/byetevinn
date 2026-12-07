import { periodInterval, type Period } from '@byetevinn/contracts';
import { addDays, eachDay, lastDayOfMonth, monthOf } from './time.js';

export type PeriodState = 'complete' | 'partial' | 'future';

/** Same rule the public contract enforces: future if it starts after today, open while it contains today. */
export function periodState(p: Period, today: string): PeriodState {
  const { start, end } = periodInterval(p);
  const effEnd = p.granularity === 'history' ? today : end;
  return start > today ? 'future' : effEnd >= today ? 'partial' : 'complete';
}

/** Interval a period covers; history spans from its first collected day to today. */
export function intervalOf(p: Period, today: string): { start: string; end: string } {
  const i = periodInterval(p);
  return p.granularity === 'history' ? { start: p.from ?? today, end: today } : i;
}

/**
 * History, every year with data, the last 25 months and the 30/365-day windows. Daily cells are
 * not published unless the granularity policy authorizes them (`withDays`): a visible total next to hidden small days could be
 * differenced, so day-level figures would force their totals to be suppressed (daily extremes are
 * available as records instead).
 */
export function standardPeriods(
  today: string,
  firstDay: string | null,
  withDays = false,
  allMonths = false,
  allDays = false,
): Period[] {
  const periods: Period[] = [{ granularity: 'history', from: firstDay }];
  const firstYear = Number((firstDay ?? today).slice(0, 4));
  for (let y = firstYear; y <= Number(today.slice(0, 4)); y++)
    periods.push({ granularity: 'year', year: y });
  let month = monthOf(today);
  const firstMonth = allMonths && firstDay ? monthOf(firstDay) : null;
  const months: string[] = [];
  for (let i = 0; firstMonth ? month >= firstMonth : i < 25; i++) {
    months.push(month);
    month = monthOf(addDays(`${month}-01`, -1));
  }
  for (const m of months.reverse()) periods.push({ granularity: 'month', month: m });
  if (withDays) {
    const dayFrom = allDays && firstDay ? firstDay : addDays(today, -30);
    for (const d of eachDay(dayFrom, today)) periods.push({ granularity: 'day', date: d });
  }
  periods.push(
    { granularity: 'rolling', days: 7, asOf: today },
    { granularity: 'rolling', days: 30, asOf: today },
    { granularity: 'rolling', days: 90, asOf: today },
    { granularity: 'rolling', days: 365, asOf: today },
  );
  return periods;
}

export { lastDayOfMonth };
