import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '../../filesystem/fs.js';
import { openStore } from '../../persistence/store.js';
import { createBackup, restoreBackup, stateFiles } from '../backup.js';

const NOW = () => Date.parse('2026-12-09T12:00:00Z');
const CP = {
  collector: 'test',
  sourceId: 's1',
  state: 'complete' as const,
  lastRunAt: '2026-12-09T12:00:00Z',
  lastSuccessAt: '2026-12-09T12:00:00Z',
  cursor: null,
  window: null,
  coveredThrough: null,
  gaps: [],
  schemaVersion: 1 as const,
  methodologyVersion: '1.0.0',
};

describe('F1 (P0): durable code-enrichment queue, recovery, and disclosure continuity in backup/restore', () => {
  it('includes code-enrichment.json and recovery/*.json in stateFiles and excludes derived caches', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { owner: 'test', methodologyVersion: '1.0.0', now: NOW });
    await store.commit({ checkpoints: [CP] });
    const queue = JSON.stringify({
      version: 1,
      gaps: {
        ['deadbeef'.repeat(5)]: { status: 'merge-excluded', updatedAt: '2026-12-09T10:00:00Z' },
        ['cafebabe'.repeat(5)]: { status: 'pending', updatedAt: '2026-12-09T10:00:00Z' },
      },
    });
    await store.fs.writeAtomic('indexes/code-enrichment.json', queue);
    await store.fs.writeAtomic('indexes/recovery/camp-1.json', '{"version":1}');
    await store.fs.writeAtomic('indexes/day-state.json', '{"layout":3}');
    await store.fs.writeAtomic('indexes/languages.json', '{"version":1}');

    const files = await stateFiles(store.fs);
    expect(files).toContain('indexes/code-enrichment.json');
    expect(files).toContain('indexes/recovery/camp-1.json');
    expect(files).not.toContain('indexes/day-state.json');
    expect(files).not.toContain('indexes/languages.json');

    const count = await createBackup(store.fs, 'snap-1');
    expect(count).toBeGreaterThanOrEqual(3);

    // Corrupt/delete queue and restore: queue and recovery must return intact.
    await store.fs.remove('indexes/code-enrichment.json');
    await store.fs.remove('indexes/recovery/camp-1.json');
    await restoreBackup(store.fs, 'snap-1');
    expect(await store.fs.read('indexes/code-enrichment.json')).toBe(queue);
    expect(await store.fs.read('indexes/recovery/camp-1.json')).toBe('{"version":1}');
    // F6: derived caches existing before restore must be invalidated/removed.
    expect(await store.fs.read('indexes/day-state.json')).toBeNull();
    expect(await store.fs.read('indexes/languages.json')).toBeNull();
    await store.close();
  });

  it('F6: merges disclosure-history monotonically even when preservePublished is true and marks complete=false on corruption/legacy', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { owner: 'test', methodologyVersion: '1.0.0', now: NOW });
    await store.commit({ checkpoints: [CP] });
    await store.fs.writeAtomic(
      'published/init.json',
      JSON.stringify({ version: 1, sequence: 2, lastPublishedAt: '2026-12-08T10:00:00Z' }),
    );
    await store.fs.writeAtomic(
      'published/disclosure-history.json',
      JSON.stringify({
        version: 1,
        complete: true,
        periods: [
          { key: 'month:2026-01', start: '2026-01-01', end: '2026-01-31', metrics: ['activeDays'] },
        ],
        records: [],
      }),
    );
    await createBackup(store.fs, 'seq-2');

    // Current state has HIGHER sequence (5) -> preservePublished is TRUE, but lacks month:2026-01
    // and has corrupted/legacy state.
    await store.fs.writeAtomic(
      'published/init.json',
      JSON.stringify({ version: 1, sequence: 5, lastPublishedAt: '2026-12-09T10:00:00Z' }),
    );
    await store.fs.writeAtomic(
      'published/disclosure-history.json',
      JSON.stringify({
        version: 1,
        complete: true,
        periods: [
          { key: 'month:2026-03', start: '2026-03-01', end: '2026-03-31', metrics: ['activeDays'] },
        ],
        records: [],
      }),
    );

    await restoreBackup(store.fs, 'seq-2');
    const merged = JSON.parse((await store.fs.read('published/disclosure-history.json'))!);
    expect(merged.periods.map((p: { key: string }) => p.key)).toEqual([
      'month:2026-01',
      'month:2026-03',
    ]);
    expect(merged.complete).toBe(true);

    // If current disclosure-history.json is corrupted, merge forces complete=false while preserving backup periods.
    await store.fs.writeAtomic('published/disclosure-history.json', '{corrupt');
    await restoreBackup(store.fs, 'seq-2');
    const mergedCorrupt = JSON.parse((await store.fs.read('published/disclosure-history.json'))!);
    expect(mergedCorrupt.complete).toBe(false);
    expect(mergedCorrupt.periods.map((p: { key: string }) => p.key)).toEqual(['month:2026-01']);
    await store.close();
  });

  it('conservatively blocks restoring a legacy backup missing code-enrichment.json unless explicitly allowed', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { owner: 'test', methodologyVersion: '1.0.0', now: NOW });
    await store.commit({ checkpoints: [CP] });
    await createBackup(store.fs, 'legacy-no-queue');

    await store.fs.writeAtomic(
      'indexes/code-enrichment.json',
      JSON.stringify({ version: 1, gaps: { ['a'.repeat(40)]: { status: 'merge-excluded' } } }),
    );
    await expect(restoreBackup(store.fs, 'legacy-no-queue')).rejects.toThrow(
      /code-enrichment queue/,
    );
    expect(await store.fs.read('indexes/code-enrichment.json')).not.toBeNull();

    await restoreBackup(store.fs, 'legacy-no-queue', { allowLegacyWithoutCodeEnrichment: true });
    expect(await store.fs.read('indexes/code-enrichment.json')).toBeNull();
    await store.close();
  });

  it('merges disclosure-history.json monotonically even when restoring a backup with higher sequence', async () => {
    const fs = createMemoryFs();
    const store = await openStore(fs, { owner: 'test', methodologyVersion: '1.0.0', now: NOW });
    await store.commit({ checkpoints: [CP] });
    await store.fs.writeAtomic(
      'published/init.json',
      JSON.stringify({ version: 1, sequence: 5, lastPublishedAt: '2026-12-09T10:00:00Z' }),
    );
    await store.fs.writeAtomic(
      'published/disclosure-history.json',
      JSON.stringify({
        version: 1,
        complete: true,
        periods: [
          { key: 'month:2026-02', start: '2026-02-01', end: '2026-02-28', metrics: ['activeDays'] },
        ],
        records: [],
      }),
    );
    await createBackup(store.fs, 'newer-seq');

    // Current state has lower sequence (2) but knows about month:2026-01 that backup lacks!
    await store.fs.writeAtomic(
      'published/init.json',
      JSON.stringify({ version: 1, sequence: 2, lastPublishedAt: '2026-12-08T10:00:00Z' }),
    );
    await store.fs.writeAtomic(
      'published/disclosure-history.json',
      JSON.stringify({
        version: 1,
        complete: true,
        periods: [
          { key: 'month:2026-01', start: '2026-01-01', end: '2026-01-31', metrics: ['activeDays'] },
        ],
        records: [],
      }),
    );

    await restoreBackup(store.fs, 'newer-seq');
    const merged = JSON.parse((await store.fs.read('published/disclosure-history.json'))!);
    const keys = merged.periods.map((p: { key: string }) => p.key);
    expect(keys).toEqual(['month:2026-01', 'month:2026-02']);
    await store.close();
  });
});
