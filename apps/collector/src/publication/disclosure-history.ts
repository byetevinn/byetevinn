import {
  definedMetrics,
  localDate,
  periodInterval,
  periodKey,
  recordKey,
  recordSpan,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import type { DisclosedHistory, DisclosedPeriodEntry } from '@byetevinn/privacy';
import { canonical, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';

export const DISCLOSURE_HISTORY = 'published/disclosure-history.json';

const HistoryPeriodSchema = z
  .object({
    key: z.string().min(1),
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    metrics: z.array(z.string().min(1)),
  })
  .strict();

const DisclosureHistorySchema = z
  .object({
    version: z.literal(1),
    complete: z.boolean(),
    periods: z.array(HistoryPeriodSchema),
    records: z.array(z.string().min(1)),
  })
  .strict();

export type PersistedDisclosureHistory = z.infer<typeof DisclosureHistorySchema>;

function isDisclosedValue(v: { status: string; value: number | null } | undefined): boolean {
  return (
    v !== undefined && v.status !== 'suppressed' && v.status !== 'unavailable' && v.value !== null
  );
}

function addPeriod(
  map: Map<string, { start: string; end: string; metrics: Set<MetricId> }>,
  key: string,
  start: string,
  end: string,
  metrics: readonly MetricId[],
): void {
  if (metrics.length === 0) return;
  const existing = map.get(key);
  if (!existing) {
    map.set(key, { start, end, metrics: new Set(metrics) });
    return;
  }
  if (start < existing.start) existing.start = start;
  if (end > existing.end) existing.end = end;
  for (const m of metrics) existing.metrics.add(m);
}

export function extractDisclosedFromDataset(dataset: PublicDataset): {
  periods: DisclosedPeriodEntry[];
  records: string[];
} {
  const today = localDate(dataset.generatedAt);
  const periodMap = new Map<string, { start: string; end: string; metrics: Set<MetricId> }>();
  for (const rec of dataset.periods) {
    const iv = periodInterval(rec.period);
    const end =
      rec.period.granularity === 'history'
        ? today
        : iv.start <= today && iv.end > today
          ? today
          : iv.end;
    const metrics = definedMetrics(rec.metrics)
      .filter(([, v]) => isDisclosedValue(v))
      .map(([id]) => id as MetricId);
    addPeriod(periodMap, periodKey(rec.period), iv.start, end, metrics);
  }
  const records = new Set<string>();
  for (const r of dataset.records) {
    if (!isDisclosedValue(r)) continue;
    records.add(recordKey(r));
    if (r.periods.length === 1) {
      const p = r.periods[0]!;
      const span = recordSpan(p);
      addPeriod(periodMap, `${r.granularity}:${p}`, span.start, span.end, [r.metric]);
    }
  }
  const periods: DisclosedPeriodEntry[] = [...periodMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({
      key,
      start: v.start,
      end: v.end,
      metrics: [...v.metrics].sort() as MetricId[],
    }));
  return { periods, records: [...records].sort() };
}

export function mergeDisclosureHistories(
  base: PersistedDisclosureHistory | null,
  datasets: readonly PublicDataset[],
  complete: boolean,
): PersistedDisclosureHistory {
  const periodMap = new Map<string, { start: string; end: string; metrics: Set<MetricId> }>();
  const records = new Set<string>(base?.records ?? []);
  for (const p of base?.periods ?? []) {
    addPeriod(periodMap, p.key, p.start, p.end, p.metrics as MetricId[]);
  }
  for (const ds of datasets) {
    const ext = extractDisclosedFromDataset(ds);
    for (const p of ext.periods) {
      addPeriod(periodMap, p.key, p.start, p.end, p.metrics);
    }
    for (const r of ext.records) records.add(r);
  }
  return {
    version: 1,
    complete,
    periods: [...periodMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => ({
        key,
        start: v.start,
        end: v.end,
        metrics: [...v.metrics].sort(),
      })),
    records: [...records].sort(),
  };
}

export async function readPersistedDisclosureHistory(
  fs: StateFs,
): Promise<{ history: PersistedDisclosureHistory | null; corrupted: boolean }> {
  const raw = await fs.read(DISCLOSURE_HISTORY);
  if (raw === null) return { history: null, corrupted: false };
  try {
    const parsed = DisclosureHistorySchema.parse(JSON.parse(raw));
    return { history: parsed, corrupted: false };
  } catch {
    return { history: null, corrupted: true };
  }
}

export async function loadDisclosedHistory(
  fs: StateFs,
  knownDatasets: readonly PublicDataset[],
): Promise<DisclosedHistory> {
  const { history, corrupted } = await readPersistedDisclosureHistory(fs);
  if (corrupted) {
    const merged = mergeDisclosureHistories(null, knownDatasets, false);
    return {
      complete: false,
      periods: merged.periods.map((p) => ({ ...p, metrics: p.metrics as MetricId[] })),
      records: merged.records,
    };
  }
  if (history === null) {
    const complete = knownDatasets.length === 0;
    const merged = mergeDisclosureHistories(null, knownDatasets, complete);
    return {
      complete,
      periods: merged.periods.map((p) => ({ ...p, metrics: p.metrics as MetricId[] })),
      records: merged.records,
    };
  }
  const merged = mergeDisclosureHistories(history, knownDatasets, history.complete);
  return {
    complete: merged.complete,
    periods: merged.periods.map((p) => ({ ...p, metrics: p.metrics as MetricId[] })),
    records: merged.records,
  };
}

export async function buildNextDisclosureHistoryFile(
  fs: StateFs,
  datasets: readonly PublicDataset[],
  hadPriorEntries: boolean,
  forceIncomplete = false,
): Promise<[string, string]> {
  const { history, corrupted } = await readPersistedDisclosureHistory(fs);
  const complete =
    !forceIncomplete && !corrupted && (history !== null ? history.complete : !hadPriorEntries);
  const next = mergeDisclosureHistories(history, datasets, complete);
  return [DISCLOSURE_HISTORY, canonical(next)];
}
