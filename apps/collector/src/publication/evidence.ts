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

function countChangedCodeEvents(
  cur: ReadonlyMap<string, CodeEventRef>,
  prev: Record<string, CodeEventRef>,
  start: string,
  end: string,
): number {
  let changed = 0;
  for (const [id, ref] of cur) {
    if (ref.day < start || ref.day > end) continue;
    const old = prev[id];
    if (!old || old.digest !== ref.digest) changed++;
  }
  for (const [id, old] of Object.entries(prev)) {
    if (old.day >= start && old.day <= end && !cur.has(id)) changed++;
  }
  return changed;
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
  const curMap = new Map<string, CodeEventRef>(
    (currentCodeEvents ?? []).map((e) => [e.id, { day: e.day, digest: e.digest }]),
  );
  const hasDelta = currentCodeEvents !== undefined && prevEvidence?.codeEvents !== undefined;
  const deltaEvents = hasDelta ? new Map<string, number>() : undefined;
  const prevEvents = prevEvidence?.codeEvents ?? {};

  for (const rec of dataset.periods) {
    const pKey = periodKey(rec.period);
    const { start, end } = periodInterval(rec.period);
    const count = sumCommitsWithCode(state, start, end);
    const delta = deltaEvents ? countChangedCodeEvents(curMap, prevEvents, start, end) : undefined;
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
    if (deltaEvents)
      deltaEvents.set(rk, countChangedCodeEvents(curMap, prevEvents, span.start, span.end));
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
    },
  };
}

/** Filters persisted evidence so only effectively approved (non-suppressed) values and cells are stored. */
export function alignEvidenceToApproved(
  persisted: PersistedEvidence,
  approved: PublicDataset,
): PersistedEvidence {
  const approvedKeys = new Set<string>();
  const approvedValues: Record<string, number> = {};
  const approvedContributors: Record<string, number> = {};

  for (const rec of approved.periods) {
    const pKey = periodKey(rec.period);
    for (const [id, v] of definedMetrics(rec.metrics)) {
      if (!CODE_VOLUME.has(id) || v.value === null) continue;
      const k = `${pKey}|${id}`;
      approvedKeys.add(k);
      approvedValues[k] = v.value;
      if (persisted.contributors[k] !== undefined) {
        approvedContributors[k] = persisted.contributors[k]!;
      }
    }
  }
  for (const r of approved.records) {
    if (!CODE_VOLUME.has(r.metric) || r.value === null || r.periods.length === 0) continue;
    const rk = recordKey(r);
    approvedKeys.add(rk);
    approvedValues[rk] = r.value;
    if (persisted.contributors[rk] !== undefined) {
      approvedContributors[rk] = persisted.contributors[rk]!;
    }
  }
  return {
    version: 2,
    contributors: approvedContributors,
    values: approvedValues,
    ...(persisted.codeEvents && { codeEvents: persisted.codeEvents }),
  };
}
