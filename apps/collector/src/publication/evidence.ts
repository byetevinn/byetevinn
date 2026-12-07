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

export interface PersistedEvidence {
  version: 1;
  contributors: Record<string, number>;
  values: Record<string, number>;
}

export async function readEvidence(fs: StateFs): Promise<PersistedEvidence | null> {
  const raw = await fs.read(EVIDENCE_FILE);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PersistedEvidence>;
    if (p.version !== 1 || !p.contributors || !p.values) return null;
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

/**
 * Builds private event-count and snapshot-delta evidence for protected code-volume metrics from
 * `DayState` (commits with line stats). Never included in public artifacts.
 */
export function buildCodeVolumeEvidence(
  dataset: PublicDataset,
  state: DayState,
  previous: PersistedEvidence | null,
): { suppression: SuppressionEvidence; persisted: PersistedEvidence } {
  const contributors = new Map<string, number>();
  const deltaEvents = new Map<string, number>();
  const nextContrib: Record<string, number> = {};
  const nextValues: Record<string, number> = {};

  for (const rec of dataset.periods) {
    const pKey = periodKey(rec.period);
    const { start, end } = periodInterval(rec.period);
    const count = sumCommitsWithCode(state, start, end);
    for (const [id, v] of definedMetrics(rec.metrics)) {
      if (!CODE_VOLUME.has(id) || v.value === null) continue;
      const cellKey = `${pKey}|${id}`;
      contributors.set(cellKey, count);
      nextContrib[cellKey] = count;
      nextValues[cellKey] = v.value;
      if (previous && previous.contributors[cellKey] !== undefined) {
        const prevC = previous.contributors[cellKey]!;
        const prevV = previous.values[cellKey];
        deltaEvents.set(
          cellKey,
          count !== prevC ? Math.abs(count - prevC) : prevV !== v.value ? 1 : 0,
        );
      }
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
    if (previous && previous.contributors[rk] !== undefined) {
      const prevC = previous.contributors[rk]!;
      const prevV = previous.values[rk];
      deltaEvents.set(rk, count !== prevC ? Math.abs(count - prevC) : prevV !== r.value ? 1 : 0);
    }
  }

  return {
    suppression: { contributors, ...(previous ? { deltaEvents } : {}) },
    persisted: { version: 1, contributors: nextContrib, values: nextValues },
  };
}
