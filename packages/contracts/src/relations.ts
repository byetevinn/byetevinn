import { ARITHMETIC, type MetricId } from './catalog.js';
import type { MetricValue } from './metric-value.js';

export type Metrics = Partial<Record<MetricId, MetricValue | undefined>>;
export interface Issue {
  message: string;
  path: Array<string | number>;
}

/** Only fully observed values are comparable: partial, incomplete or suppressed ones are not. */
export const exact = (v: MetricValue | undefined): number | null =>
  v !== undefined && (v.status === 'observed' || v.status === 'zero') ? v.value : null;

/** Arithmetic and ordering relations inside one period record (catalog `ARITHMETIC`). */
export function relationIssues(metrics: Metrics): Issue[] {
  const out: Issue[] = [];
  for (const r of ARITHMETIC) {
    const [res, a, b] = [exact(metrics[r.result]), exact(metrics[r.a]), exact(metrics[r.b])];
    if (res === null || a === null || b === null) continue;
    const expected = r.op === 'sum' ? a + b : a - b;
    if (expected !== res) out.push({ message: 'relation_mismatch', path: ['metrics', r.result] });
  }
  const [raw, adj] = [exact(metrics.rawVolume), exact(metrics.adjustedVolume)];
  if (raw !== null && adj !== null && adj > raw)
    out.push({ message: 'adjusted_exceeds_raw', path: ['metrics', 'adjustedVolume'] });
  const [cur, best] = [exact(metrics.currentStreak), exact(metrics.longestStreak)];
  if (cur !== null && best !== null && cur > best)
    out.push({ message: 'streak_inconsistent', path: ['metrics', 'currentStreak'] });
  const [active, commits, avg] = [
    exact(metrics.activeDays),
    exact(metrics.commitsObserved),
    metrics.avgCommitsPerActiveDay,
  ];
  if (active === 0) {
    if (avg !== undefined && avg.status !== 'unavailable' && avg.status !== 'suppressed')
      out.push({
        message: 'average_without_denominator',
        path: ['metrics', 'avgCommitsPerActiveDay'],
      });
    if (commits !== null && commits > 0)
      out.push({ message: 'activity_without_active_days', path: ['metrics', 'commitsObserved'] });
  }
  return out;
}
