import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { runPipeline } from '../pipeline.js';
import { simulatedCollector } from '../../collectors/simulation/simulate.js';
import type { CollectRequest, CollectResult, Collector } from '../../collectors/types.js';
import {
  T0,
  SRC,
  ids,
  cfg,
  snapshot,
  approved,
  allEvents,
} from '../../../tests/helpers/pipeline-testkit.js';

describe('sync pipeline', () => {
  it('collects, persists, publishes and is idempotent on re-run', async () => {
    const fs = createMemoryFs();
    const first = await runPipeline(cfg(fs));
    expect(first.exitCode).toBe(0);
    expect(first.changes.added).toBeGreaterThan(20);
    expect(first.publish).toMatchObject({ written: true });
    expect(approved(fs).synthetic).toBe(true);
    const second = await runPipeline(cfg(fs));
    expect(second.changes).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(second.publish).toMatchObject({ change: 'none', written: false });
  });

  it('is interrupted by the budget and resumes without loss or duplication', async () => {
    const reference = createMemoryFs();
    await runPipeline(cfg(reference));
    const fs = createMemoryFs();
    const partial = await runPipeline(cfg(fs, { budget: 1 }));
    expect(partial.exitCode).toBe(2);
    expect(partial.codes).toContain('budget-exhausted');
    const resumed = await runPipeline(cfg(fs));
    expect(resumed.exitCode).toBe(0);
    expect(await allEvents(fs)).toEqual(await allEvents(reference));
  });

  it('a failing collector leaves the checkpoint behind and the next run recovers', async () => {
    const flaky = (fail: { on: boolean }): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r: CollectRequest): Promise<CollectResult> {
          if (fail.on)
            throw Object.assign(new Error('secret upstream detail ghp_' + 'a'.repeat(36)), {
              kind: 'rate-limited',
            });
          return inner.collect(r);
        },
      };
    };
    const fail = { on: true };
    const fs = createMemoryFs();
    const bad = await runPipeline(cfg(fs, { collectors: [flaky(fail)] }));
    expect(bad.exitCode).toBe(2);
    expect(bad.codes).toEqual(['rate-limited']);
    expect(JSON.stringify(bad)).not.toContain('ghp_');
    fail.on = false;
    const good = await runPipeline(cfg(fs, { collectors: [flaky(fail)] }));
    expect(good.exitCode).toBe(0);
    const ref = createMemoryFs();
    await runPipeline(cfg(ref, { collectors: [simulatedCollector('commits')] }));
    expect(await allEvents(fs)).toEqual(await allEvents(ref));
  });

  it('a failure mid-window keeps the already committed pages and resumes from them', async () => {
    const calls: Array<string | null> = [];
    const flaky = (failAt: number): Collector => {
      const inner = simulatedCollector('commits');
      return {
        ...inner,
        async collect(r: CollectRequest): Promise<CollectResult> {
          calls.push(r.cursor);
          if (calls.length === failAt) throw new Error('boom');
          return inner.collect(r);
        },
      };
    };
    const one = {
      sources: [SRC[0]!],
      authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
    };
    const fs = createMemoryFs();
    const bad = await runPipeline(cfg(fs, { ...one, collectors: [flaky(2)], initialDays: 900 }));
    expect(bad.exitCode).toBe(2);
    const stored = (await allEvents(fs)).length;
    expect(stored).toBe(100); // page 1 survived the crash of page 2
    calls.length = 0;
    await runPipeline(cfg(fs, { ...one, collectors: [flaky(-1)], initialDays: 900 }));
    expect(calls[0]).not.toBeNull(); // resumed from the saved position, not from the start
  });

  it('dry-run changes nothing in the state', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const before = snapshot(fs);
    const dry = await runPipeline(cfg(fs, { dryRun: true, now: () => T0 + 3 * 86_400_000 }));
    expect(dry.dryRun).toBe(true);
    expect(dry.changes.added).toBeGreaterThan(0);
    expect(snapshot(fs)).toBe(before);
    const empty = createMemoryFs();
    await runPipeline(cfg(empty, { dryRun: true }));
    expect(empty.files.size).toBe(0);
  });

  it('incremental dataset equals a full rebuild', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const later = (d: number) => ({ now: () => T0 + d * 86_400_000 });
    await runPipeline(cfg(fs, later(2)));
    const r = await runPipeline(cfg(fs, later(5)));
    expect(r.stateRebuilt).toBe(false);
    const incremental = approved(fs);
    fs.files.delete('indexes/day-state.json');
    fs.files.delete('published/hashes.json');
    const rebuilt = await runPipeline(cfg(fs, later(5)));
    expect(rebuilt.stateRebuilt).toBe(true);
    expect(approved(fs).periods).toEqual(incremental.periods);
    expect(approved(fs).records).toEqual(incremental.records);
  });

  it('rejects a second concurrent writer', async () => {
    const fs = createMemoryFs();
    const holder = await openStore(fs, {
      owner: 'holder',
      methodologyVersion: 'm1',
      now: () => T0,
    });
    const r = await runPipeline(cfg(fs));
    expect(r.exitCode).toBe(3);
    expect(r.blocked).toBe('state-locked');
    await holder.close();
  });
});

describe('authorization and privacy', () => {
  it('collection-only sources never influence the public dataset', async () => {
    const only1 = { collect: ids(SRC), disclose: new Set(['sim:1']) };
    const a = createMemoryFs();
    await runPipeline(cfg(a, { authorization: only1 }));
    const b = createMemoryFs();
    await runPipeline(
      cfg(b, {
        sources: [SRC[0]!],
        authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
      }),
    );
    expect(approved(a).periods).toEqual(approved(b).periods);
    expect((await allEvents(a)).some((id) => id.includes('sim:2'))).toBe(true);
    expect(approved(a).coverage.find((c: any) => c.source === 'commits').status).toBe('complete');
  });

  it('does not collect a source that is not authorized for collection', async () => {
    const fs = createMemoryFs();
    await runPipeline(
      cfg(fs, { authorization: { collect: new Set(['sim:1']), disclose: ids(SRC) } }),
    );
    expect((await allEvents(fs)).some((id) => id.includes('sim:2'))).toBe(false);
    expect(approved(fs).coverage.find((c: any) => c.source === 'commits').status).toBe('partial'); // sim:2 expected but absent
  });

  it('blocks without maintainer authorization or collectors, without touching state', async () => {
    const fs = createMemoryFs();
    expect((await runPipeline(cfg(fs, { authorized: false }))).blocked).toBe(
      'disclosure-not-authorized',
    );
    expect((await runPipeline(cfg(fs, { collectors: [] }))).blocked).toBe('no-collectors');
    // lease records are not state: nothing else may have been written
    expect([...fs.files.keys()].filter((k) => !k.startsWith('lock/'))).toEqual([]);
  });

  it('leaks no canary into the dataset, report or state outside private storage', async () => {
    const canary = 'acme-internal-billing-repo';
    const src = [{ id: canary, kinds: ['commits', 'prs'] as const }];
    const fs = createMemoryFs();
    const r = await runPipeline(
      cfg(fs, { sources: src, authorization: { collect: ids(src), disclose: ids(src) } }),
    );
    expect(JSON.stringify(r)).not.toContain(canary);
    expect(JSON.stringify(approved(fs))).not.toContain(canary);
    for (const p of ['published/approved.json', 'published/hashes.json'])
      expect(fs.files.get(p) ?? '').not.toContain(canary);
  });

  it('invalidates the previous result when the authorization changes', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const r = await runPipeline(
      cfg(fs, { authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) } }),
    );
    expect(r.publish?.change).toBe('authorization');
    expect(r.stateRebuilt).toBe(true);
  });
});
