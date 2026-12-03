import { addDays } from '../periods/time.js';

export interface Run {
  from: string;
  to: string;
  length: number;
}

/** Maximal runs of consecutive active days inside [start, end]; `active` is sorted ascending. */
export function runsIn(active: readonly string[], start: string, end: string): Run[] {
  const runs: Run[] = [];
  let cur: Run | null = null;
  for (const d of active) {
    if (d < start || d > end) continue;
    if (cur && addDays(cur.to, 1) === d) {
      cur.to = d;
      cur.length++;
    } else {
      if (cur) runs.push(cur);
      cur = { from: d, to: d, length: 1 };
    }
  }
  if (cur) runs.push(cur);
  return runs;
}

/**
 * Streak alive at `end`: the run ending on `end`, or on the day before when `end` is today and
 * today is still open without activity (the streak is not broken until the day closes).
 * Never counts days before `start`: a period's streak stays inside the period.
 */
export function currentStreak(
  active: ReadonlySet<string>,
  end: string,
  today: string,
  start: string,
): number {
  let day = end;
  if (end === today && !active.has(end)) day = addDays(end, -1);
  let n = 0;
  while (day >= start && active.has(day)) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}
