import { ADDITIVE } from '../metrics/catalog.js';
import { localDate } from '../periods/dates.js';
import type { PublicDataset } from './dataset.js';
import { definedMetrics } from './period-record.js';
import { addDays, daysBetween, periodInterval } from '../periods/period-interval.js';
import { periodKey } from '../periods/period.js';
import { exact, type Issue } from '../metrics/relations.js';
import { recordKey } from '../records/records.js';

type Cells = Map<string, number>;

/** Exact (observed/zero) cell values by `metric|periodKey`. */
function exactCells(d: PublicDataset): Cells {
  const cells: Cells = new Map();
  for (const rec of d.periods) {
    for (const [id, v] of definedMetrics(rec.metrics)) {
      const x = exact(v);
      if (x !== null) cells.set(`${id}|${periodKey(rec.period)}`, x);
    }
  }
  return cells;
}

function periodStateIssues(d: PublicDataset, today: string): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  d.periods.forEach((rec, i) => {
    const key = periodKey(rec.period);
    if (seen.has(key)) out.push({ message: 'duplicate_period', path: ['periods', i] });
    seen.add(key);
    const p = rec.period;
    if (p.granularity === 'custom' && p.from > p.to) return;
    const { start, end: rawEnd } = periodInterval(p);
    const end = p.granularity === 'history' ? today : rawEnd;
    if (p.granularity === 'rolling' && p.asOf > today)
      out.push({ message: 'rolling_window_in_future', path: ['periods', i, 'period'] });
    const expected = start > today ? 'future' : end >= today ? 'partial' : 'complete';
    if (rec.state !== expected)
      out.push({ message: 'period_state_mismatch', path: ['periods', i, 'state'] });
    const days = daysBetween(start, end > today ? today : end);
    for (const id of ['activeDays', 'currentStreak', 'longestStreak'] as const) {
      const v = exact(rec.metrics[id]);
      if (v !== null && start <= today && v > days)
        out.push({ message: 'days_exceed_period', path: ['periods', i, 'metrics', id] });
    }
  });
  return out;
}

/** A parent period equals the sum of its children only when all children are present and exact. */
function additivityIssues(d: PublicDataset, cells: Cells): Issue[] {
  const out: Issue[] = [];
  d.periods.forEach((rec, i) => {
    const p = rec.period;
    if (p.granularity !== 'month' && p.granularity !== 'year') return;
    const children: string[] =
      p.granularity === 'month'
        ? Array.from({ length: daysBetween(`${p.month}-01`, periodInterval(p).end) }, (_, n) =>
            periodKey({ granularity: 'day', date: addDays(`${p.month}-01`, n) }),
          )
        : Array.from({ length: 12 }, (_, n) =>
            periodKey({
              granularity: 'month',
              month: `${p.year}-${String(n + 1).padStart(2, '0')}`,
            }),
          );
    for (const id of ADDITIVE) {
      const parent = cells.get(`${id}|${periodKey(p)}`);
      const parts = children.map((c) => cells.get(`${id}|${c}`));
      if (parent === undefined || parts.some((x) => x === undefined)) continue;
      if (parts.reduce<number>((a, b) => a + (b ?? 0), 0) !== parent)
        out.push({ message: 'children_sum_mismatch', path: ['periods', i, 'metrics', id] });
    }
  });
  return out;
}

function recordIssues(d: PublicDataset, cells: Cells, today: string): Issue[] {
  const out: Issue[] = [];
  const seen = new Set<string>();
  d.records.forEach((r, i) => {
    const key = recordKey(r);
    if (seen.has(key)) out.push({ message: 'duplicate_record', path: ['records', i] });
    seen.add(key);
    if (r.coverage.to !== null && r.coverage.to > today)
      out.push({ message: 'coverage_in_future', path: ['records', i, 'coverage'] });
    if (r.window.kind === 'year' && r.window.year > Number(today.slice(0, 4)))
      out.push({ message: 'record_window_in_future', path: ['records', i, 'window'] });
    if (r.value === null || r.granularity === 'streak') return;
    if (r.status !== 'observed' && r.status !== 'incomplete') return;
    for (const p of r.periods) {
      const cell = cells.get(`${r.metric}|${r.granularity}:${p}`);
      if (cell !== undefined && cell !== r.value)
        out.push({ message: 'record_conflicts_with_period', path: ['records', i, 'value'] });
    }
    if (r.status !== 'observed') return;
    const prefix = `${r.metric}|${r.granularity}:`;
    const year = r.window.kind === 'year' ? String(r.window.year) : '';
    for (const [k, v] of cells) {
      if (k.startsWith(prefix) && k.slice(prefix.length).startsWith(year) && v > r.value)
        out.push({ message: 'record_exceeded_by_period', path: ['records', i, 'value'] });
    }
  });
  return out;
}

function metadataIssues(d: PublicDataset, today: string): Issue[] {
  const out: Issue[] = [];
  const { sync } = d;
  const at = (s: string | null): number => (s === null ? -Infinity : Date.parse(s));
  const gen = Date.parse(d.generatedAt);
  const bad = (m: string, k: string): void => void out.push({ message: m, path: ['sync', k] });
  const stamps = [
    'lastAttemptAt',
    'lastPartialSyncAt',
    'lastFullSyncAt',
    'lastChangeAt',
    'lastFullReconcileAt',
  ] as const;
  for (const k of stamps) if (at(sync[k]) > gen) bad('timestamp_after_generation', k);
  for (const k of ['lastPartialSyncAt', 'lastFullSyncAt'] as const)
    if (at(sync[k]) > at(sync.lastAttemptAt)) bad('sync_after_attempt', k);
  if (
    sync.lastChangeAt !== null &&
    at(sync.lastChangeAt) > Math.max(at(sync.lastPartialSyncAt), at(sync.lastFullSyncAt))
  )
    bad('change_after_last_sync', 'lastChangeAt');
  if (sync.state === 'never' && stamps.some((k) => sync[k] !== null))
    bad('sync_state_mismatch', 'state');
  if (sync.state !== 'never' && sync.lastAttemptAt === null) bad('sync_state_mismatch', 'state');
  if (
    sync.state === 'ok' &&
    (sync.lastFullSyncAt === null || sync.lastFullSyncAt !== sync.lastAttemptAt)
  )
    bad('sync_state_mismatch', 'state');
  if (
    sync.state === 'partial' &&
    (sync.lastPartialSyncAt === null || sync.lastPartialSyncAt !== sync.lastAttemptAt)
  )
    bad('sync_state_mismatch', 'state');
  if (sync.state === 'stale' && sync.lastFullSyncAt === null && sync.lastPartialSyncAt === null)
    bad('sync_state_mismatch', 'state');
  if (sync.lastFullReconcileAt !== null && sync.lastFullSyncAt === null)
    bad('reconcile_without_full_sync', 'lastFullReconcileAt');
  if (d.synthetic !== (d.dataScope === 'synthetic'))
    out.push({ message: 'scope_synthetic_mismatch', path: ['dataScope'] });
  if (d.localOnly === true && d.synthetic)
    out.push({ message: 'local_only_cannot_be_synthetic', path: ['localOnly'] });
  const gran: Array<[keyof typeof d.granularity, string]> = [
    ['day', 'day'],
    ['month', 'month'],
    ['year', 'year'],
  ];
  for (const [g, key] of gran) {
    if (d.granularity[g] === 'available') continue;
    if (d.periods.some((p) => p.period.granularity === key))
      out.push({ message: 'granularity_not_available', path: ['granularity', g] });
  }
  const sources = new Set<string>();
  d.coverage.forEach((c, i) => {
    if (sources.has(c.source)) out.push({ message: 'duplicate_coverage', path: ['coverage', i] });
    sources.add(c.source);
    const nulls = (c.from === null ? 1 : 0) + (c.to === null ? 1 : 0);
    if (c.status === 'unavailable' && nulls !== 2)
      out.push({ message: 'coverage_status_mismatch', path: ['coverage', i] });
    if (c.status === 'complete' && nulls !== 0)
      out.push({ message: 'coverage_status_mismatch', path: ['coverage', i] });
    if (c.to !== null && c.to > today)
      out.push({ message: 'coverage_in_future', path: ['coverage', i] });
  });
  const langs = new Set<string>();
  d.languages.forEach((l, i) => {
    const key = `${l.basis}|${l.language}`;
    if (langs.has(key)) out.push({ message: 'duplicate_language', path: ['languages', i] });
    langs.add(key);
  });
  return out;
}

/** Cross-field semantic checks. Incomparable periods (different coverage) are never forced equal. */
export function datasetIssues(d: PublicDataset): Issue[] {
  const today = localDate(d.generatedAt);
  const cells = exactCells(d);
  return [
    ...periodStateIssues(d, today),
    ...additivityIssues(d, cells),
    ...recordIssues(d, cells, today),
    ...metadataIssues(d, today),
  ];
}
