import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { createMemoryFs } from '@byetevinn/storage';
import { emptyBucket } from '@byetevinn/metrics';
import { beginPublication, confirmDisclosure, effectivePrevious } from '../disclosure.js';
import { DISCLOSURE_HISTORY } from '../disclosure-history.js';
import { approveAndStore } from '../publish.js';
import { cloneToMemory } from '../../state/state-cache.js';

function makeDataset(
  generatedAt: string,
  janStatus: 'observed' | 'suppressed',
  janValue: number | null,
) {
  const d: any = structuredClone(syntheticDataset());
  d.synthetic = false;
  d.dataScope = 'private-aggregates';
  d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
  d.generatedAt = generatedAt;
  d.periods = [
    {
      period: { granularity: 'year', year: 2026 },
      state: 'partial',
      metrics: { activeDays: { status: 'suppressed', value: null } },
    },
    {
      period: { granularity: 'month', month: '2026-01' },
      state: 'complete',
      metrics: { activeDays: { status: janStatus, value: janValue } },
    },
    {
      period: { granularity: 'month', month: '2026-02' },
      state: 'complete',
      metrics: { activeDays: { status: 'suppressed', value: null } },
    },
    {
      period: { granularity: 'month', month: '2026-03' },
      state: 'complete',
      metrics: { activeDays: { status: 'observed', value: 10 } },
    },
    {
      period: { granularity: 'month', month: '2026-04' },
      state: 'partial',
      metrics: { activeDays: { status: 'partial', value: 5 } },
    },
  ];
  d.records = [];
  d.languages = [];
  return d;
}

const HEX_A = 'a'.repeat(64);
const HEX_B = 'b'.repeat(64);
const SHA1 = '1'.repeat(40);

describe('durable disclosure history in StateFs (F1.2)', () => {
  it('retains Snapshot A disclosed periods after Snapshot B suppresses them and confirms', async () => {
    const fs = createMemoryFs();
    const snapA = makeDataset('2026-04-01T10:00:00Z', 'observed', 5);
    await beginPublication(fs, {
      record: {
        version: 1,
        sequence: 1,
        snapshotSha256: HEX_A,
        manifestSha256: HEX_A,
        authorizationHash: HEX_A,
        methodologyVersion: '1.0.0',
        at: '2026-04-01T10:00:00Z',
      },
      dataset: snapA,
    });
    await confirmDisclosure(fs, SHA1, '2026-04-01T10:01:00Z', HEX_A);

    const snapB = makeDataset('2026-04-02T10:00:00Z', 'suppressed', null);
    await beginPublication(fs, {
      record: {
        version: 1,
        sequence: 2,
        snapshotSha256: HEX_B,
        manifestSha256: HEX_B,
        authorizationHash: HEX_A,
        methodologyVersion: '1.0.0',
        at: '2026-04-02T10:00:00Z',
      },
      dataset: snapB,
    });
    await confirmDisclosure(fs, SHA1, '2026-04-02T10:01:00Z', HEX_B);

    const eff = await effectivePrevious(fs);
    expect(eff).not.toBeNull();
    expect(eff!.disclosedHistory.complete).toBe(true);
    const jan = eff!.disclosedHistory.periods.find((p) => p.key === 'month:2026-01');
    expect(jan).toBeDefined();
    expect(jan!.metrics).toContain('activeDays');
  });

  it('marks history incomplete (fail-closed) when disclosure-history.json is missing or corrupted', async () => {
    const fs = createMemoryFs();
    const snapA = makeDataset('2026-04-01T10:00:00Z', 'observed', 5);
    await beginPublication(fs, {
      record: {
        version: 1,
        sequence: 1,
        snapshotSha256: HEX_A,
        manifestSha256: HEX_A,
        authorizationHash: HEX_A,
        methodologyVersion: '1.0.0',
        at: '2026-04-01T10:00:00Z',
      },
      dataset: snapA,
    });
    await confirmDisclosure(fs, SHA1, '2026-04-01T10:01:00Z', HEX_A);

    fs.files.delete(DISCLOSURE_HISTORY);
    const effMissing = await effectivePrevious(fs);
    expect(effMissing!.disclosedHistory.complete).toBe(false);
    expect(effMissing!.disclosedHistory.periods.some((p) => p.key === 'month:2026-01')).toBe(true);

    fs.files.set(DISCLOSURE_HISTORY, '{corrupted');
    const effCorrupt = await effectivePrevious(fs);
    expect(effCorrupt!.disclosedHistory.complete).toBe(false);
  });

  it('never treats orphan disclosure-history.json as first-publication and preserves code-enrichment in dry-run clone', async () => {
    const fs = createMemoryFs();
    await fs.writeAtomic(
      DISCLOSURE_HISTORY,
      JSON.stringify({
        version: 1,
        complete: true,
        periods: [
          { key: 'month:2026-01', start: '2026-01-01', end: '2026-01-31', metrics: ['activeDays'] },
        ],
        records: [],
      }),
    );
    await fs.writeAtomic(
      'indexes/code-enrichment.json',
      JSON.stringify({ version: 1, gaps: { [SHA1]: { status: 'merge-excluded' } } }),
    );
    const cloned = await cloneToMemory(fs);
    expect(await cloned.read('indexes/code-enrichment.json')).not.toBeNull();
    expect(await cloned.read(DISCLOSURE_HISTORY)).not.toBeNull();

    // Even without disclosed.json, orphan disclosure-history.json prevents first-publication parent release.
    const res = await approveAndStore({
      fs: cloned,
      state: new Map([
        [
          '2026-01-10',
          {
            ...emptyBucket(),
            commits: 5,
            commitsWithCode: 5,
            code: { rawAdded: 10, rawRemoved: 0, adjAdded: 10, adjRemoved: 0 },
            active: true,
          },
        ],
      ]),
      coverage: [],
      nowIso: '2026-04-10T15:00:00Z',
      methodologyVersion: '1.0.0',
      fingerprint: 'fp-1',
      authorized: true,
      synthetic: false,
      languages: [],
      sync: { outcome: 'full', mode: 'sync', reconcileFull: false },
      dataScope: 'private-aggregates',
      bootstrap: true,
      dryRun: true,
    });
    expect(res.written).toBe(false);
    expect(await fs.read('published/approved.json')).toBeNull();
  });
});
