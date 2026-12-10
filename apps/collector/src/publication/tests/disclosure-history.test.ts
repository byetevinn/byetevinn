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

describe('withdrawal with missing baseline', () => {
  it('never treats orphan invalidation or withdrawal receipt as first-publication', async () => {
    const state = new Map<string, ReturnType<typeof emptyBucket>>();
    for (let m = 1; m <= 12; m++) {
      for (let d = 1; d <= (m === 1 ? 2 : m === 2 ? 3 : 6); d++) {
        state.set('2025-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'), {
          ...emptyBucket(),
          active: true,
          commits: 1,
          commitsWithCode: 1,
        });
      }
    }
    const options = {
      state,
      coverage: (['official', 'commits', 'prs', 'issues', 'reviews'] as const).map((source) => ({
        source,
        status: 'complete' as const,
        from: '2025-01-01',
        to: '2026-12-09',
      })),
      nowIso: '2026-12-09T15:00:00Z',
      methodologyVersion: '1.0.0',
      fingerprint: 'fp',
      authorized: true,
      synthetic: false,
      languages: [],
      sync: { outcome: 'full' as const, mode: 'sync' as const, reconcileFull: false },
      dataScope: 'private-aggregates' as const,
      allMonths: true,
      bootstrap: true,
      dryRun: true,
      policy: { minCount: 5, ownCountsAuthorized: false },
    };
    const first = await approveAndStore({ ...options, fs: createMemoryFs() });
    const year = (r: typeof first) =>
      r.approved.periods.find((p) => p.period.granularity === 'year' && p.period.year === 2025)
        ?.metrics.activeDays;
    expect(year(first)).toEqual({ status: 'observed', value: 65 });
    for (const [path, raw] of [
      [
        'published/invalidation.json',
        JSON.stringify({ version: 1, at: '2026-12-08T15:00:00Z', reason: 'manual' }),
      ],
      ['published/withdrawal-confirmed.json', '{}'],
    ] as const) {
      const fs = createMemoryFs();
      await fs.writeAtomic(path, raw);
      const guarded = await approveAndStore({ ...options, fs });
      expect(year(guarded)).toEqual({ status: 'suppressed', value: null });
    }
  });
});

it('keeps disclosure history incomplete when the first new intent follows an orphan invalidation', async () => {
  const fs = createMemoryFs();
  await fs.writeAtomic(
    'published/invalidation.json',
    JSON.stringify({
      version: 1,
      at: '2026-04-01T09:00:00Z',
      reason: 'manual',
    }),
  );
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
    dataset: makeDataset('2026-04-01T10:00:00Z', 'observed', 5),
  });
  expect((await effectivePrevious(fs))?.disclosedHistory.complete).toBe(false);
  await confirmDisclosure(fs, SHA1, '2026-04-01T10:01:00Z', HEX_A);
  expect((await effectivePrevious(fs))?.disclosedHistory.complete).toBe(false);
});
