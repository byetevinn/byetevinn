import {
  definedMetrics,
  periodInterval,
  periodKey,
  recordKey,
  recordSpan,
  type MetricId,
  type PublicDataset,
} from '@byetevinn/contracts';
import type { DayState } from '@byetevinn/metrics';
import type { SuppressionEvidence } from '@byetevinn/privacy';
import type { StateFs } from '@byetevinn/storage';

export const EVIDENCE_FILE = 'published/evidence.json';

const CODE_VOLUME: ReadonlySet<MetricId> = new Set([
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'netGrowth',
  'rawVolume',
  'adjustedVolume',
  'excludedVolume',
]);

export interface CodeEventRef {
  day: string;
  digest: string;
}

export interface PersistedEvidence {
  version: 1 | 2;
  contributors: Record<string, number>;
  values: Record<string, number>;
  codeEvents?: Record<string, CodeEventRef>;
  /** Per-cell/period baseline events effectively published, so suppressed/held cells never advance baseline. */
  periodEvents?: Record<string, Record<string, CodeEventRef>>;
}

export async function readEvidence(fs: StateFs): Promise<PersistedEvidence | null> {
  const raw = await fs.read(EVIDENCE_FILE);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PersistedEvidence>;
    if ((p.version !== 1 && p.version !== 2) || !p.contributors || !p.values) return null;
    return p as PersistedEvidence;
  } catch {
    return null;
  }
}

function sumCommitsWithCode(state: DayState, start: string, end: string): number {
  let total = 0;
  for (const [day, bucket] of state) {
    if (day >= start && day <= end) total += bucket.commitsWithCode;
  }
  return total;
}

function sliceEvents(
  cur: ReadonlyMap<string, CodeEventRef>,
  start: string,
  end: string,
): Record<string, CodeEventRef> {
  const out: Record<string, CodeEventRef> = {};
  for (const [id, ref] of cur) {
    if (ref.day >= start && ref.day <= end) out[id] = ref;
  }
  return out;
}

function countChangedInWindow(
  curSlice: Record<string, CodeEventRef>,
  prevSlice: Record<string, CodeEventRef>,
): number {
  let changed = 0;
  for (const [id, ref] of Object.entries(curSlice)) {
    const old = prevSlice[id];
    if (!old || old.digest !== ref.digest || old.day !== ref.day) changed++;
  }
  for (const id of Object.keys(prevSlice)) {
    if (!(id in curSlice)) changed++;
  }
  return changed;
}

function prevSliceFor(
  prevEvidence: PersistedEvidence | null | undefined,
  key: string,
  start: string,
  end: string,
): Record<string, CodeEventRef> | null {
  if (!prevEvidence) return null;
  if (prevEvidence.periodEvents?.[key]) return prevEvidence.periodEvents[key]!;
  if (!prevEvidence.codeEvents) return null;
  const out: Record<string, CodeEventRef> = {};
  for (const [id, ref] of Object.entries(prevEvidence.codeEvents)) {
    if (ref.day >= start && ref.day <= end) out[id] = ref;
  }
  return out;
}

/**
 * Builds private event-count and per-event delta evidence for protected code-volume metrics from
 * `DayState` (commits with line stats) and opaque disclosable event digests. Never included in public artifacts.
 */
export function buildCodeVolumeEvidence(
  dataset: PublicDataset,
  state: DayState,
  prevEvidence?: PersistedEvidence | null,
  currentCodeEvents?: readonly (CodeEventRef & { id: string })[],
): { suppression: SuppressionEvidence; persisted: PersistedEvidence } {
  const contributors = new Map<string, number>();
  const nextContrib: Record<string, number> = {};
  const nextValues: Record<string, number> = {};
  const nextPeriodEvents: Record<string, Record<string, CodeEventRef>> = {};
  const curMap = new Map<string, CodeEventRef>(
    (currentCodeEvents ?? []).map((e) => [e.id, { day: e.day, digest: e.digest }]),
  );
  const deltaEvents = currentCodeEvents !== undefined ? new Map<string, number>() : undefined;

  for (const rec of dataset.periods) {
    const pKey = periodKey(rec.period);
    const { start, end } = periodInterval(rec.period);
    const count = sumCommitsWithCode(state, start, end);
    const curSlice = currentCodeEvents !== undefined ? sliceEvents(curMap, start, end) : undefined;
    const prevSlice = prevSliceFor(prevEvidence, pKey, start, end);
    const delta = curSlice && prevSlice ? countChangedInWindow(curSlice, prevSlice) : undefined;
    if (curSlice) nextPeriodEvents[pKey] = curSlice;
    for (const [id, v] of definedMetrics(rec.metrics)) {
      if (!CODE_VOLUME.has(id) || v.value === null) continue;
      const cellKey = `${pKey}|${id}`;
      contributors.set(cellKey, count);
      nextContrib[cellKey] = count;
      nextValues[cellKey] = v.value;
      if (deltaEvents && delta !== undefined) deltaEvents.set(cellKey, delta);
    }
  }

  for (const r of dataset.records) {
    if (!CODE_VOLUME.has(r.metric) || r.value === null || r.periods.length === 0) continue;
    const rk = recordKey(r);
    const span = recordSpan(r.periods[0]!);
    const count = sumCommitsWithCode(state, span.start, span.end);
    contributors.set(rk, count);
    nextContrib[rk] = count;
    nextValues[rk] = r.value;
    if (deltaEvents && currentCodeEvents !== undefined) {
      const curSlice = sliceEvents(curMap, span.start, span.end);
      const prevSlice = prevSliceFor(prevEvidence, rk, span.start, span.end);
      nextPeriodEvents[rk] = curSlice;
      if (prevSlice) deltaEvents.set(rk, countChangedInWindow(curSlice, prevSlice));
    }
  }

  const nextCodeEvents =
    currentCodeEvents !== undefined ? Object.fromEntries(curMap.entries()) : undefined;
  return {
    suppression: { contributors, ...(deltaEvents && { deltaEvents }) },
    persisted: {
      version: 2,
      contributors: nextContrib,
      values: nextValues,
      ...(nextCodeEvents && { codeEvents: nextCodeEvents }),
      ...(currentCodeEvents !== undefined && { periodEvents: nextPeriodEvents }),
    },
  };
}

/**
 * Aligns persisted evidence to effectively approved (non-suppressed, non-held) values so small
 * deltas accumulate against the last published baseline instead of advancing on held/suppressed cells.
 */
export function alignEvidenceToApproved(
  persisted: PersistedEvidence,
  approved: PublicDataset,
  prevEvidence?: PersistedEvidence | null,
): PersistedEvidence {
  const approvedValues: Record<string, number> = {};
  const approvedContributors: Record<string, number> = {};
  const approvedPeriodEvents: Record<string, Record<string, CodeEventRef>> = {};

  for (const rec of approved.periods) {
    const pKey = periodKey(rec.period);
    let anyPublished = false;
    let anyHeld = false;
    for (const [id, v] of definedMetrics(rec.metrics)) {
      if (!CODE_VOLUME.has(id) || v.value === null) continue;
      anyPublished = true;
      const k = `${pKey}|${id}`;
      approvedValues[k] = v.value;
      if (persisted.contributors[k] !== undefined) {
        approvedContributors[k] = persisted.contributors[k]!;
      }
      if (
        prevEvidence?.values[k] !== undefined &&
        v.value === prevEvidence.values[k] &&
        persisted.values[k] !== v.value
      ) {
        anyHeld = true;
      }
    }
    if (anyPublished && !anyHeld && persisted.periodEvents?.[pKey]) {
      approvedPeriodEvents[pKey] = persisted.periodEvents[pKey]!;
    } else if (prevEvidence?.periodEvents?.[pKey]) {
      approvedPeriodEvents[pKey] = prevEvidence.periodEvents[pKey]!;
    }
  }

  for (const r of approved.records) {
    if (!CODE_VOLUME.has(r.metric) || r.value === null || r.periods.length === 0) continue;
    const rk = recordKey(r);
    approvedValues[rk] = r.value;
    if (persisted.contributors[rk] !== undefined) {
      approvedContributors[rk] = persisted.contributors[rk]!;
    }
    const held =
      prevEvidence?.values[rk] !== undefined &&
      r.value === prevEvidence.values[rk] &&
      persisted.values[rk] !== r.value;
    if (!held && persisted.periodEvents?.[rk]) {
      approvedPeriodEvents[rk] = persisted.periodEvents[rk]!;
    } else if (prevEvidence?.periodEvents?.[rk]) {
      approvedPeriodEvents[rk] = prevEvidence.periodEvents[rk]!;
    }
  }

  return {
    version: 2,
    contributors: approvedContributors,
    values: approvedValues,
    ...(persisted.codeEvents && { codeEvents: persisted.codeEvents }),
    ...(Object.keys(approvedPeriodEvents).length > 0 && { periodEvents: approvedPeriodEvents }),
  };
}
