import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { runPipeline, type PipelineConfig } from '../pipeline.js';
import type { Collector } from '../../collectors/types.js';
import { cfg, ids, SRC } from '../../../tests/helpers/pipeline-testkit.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-08T15:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString();

function ev(
  id: string,
  kind: string,
  sourceId: string,
  occurredAt: string,
  updatedAt = occurredAt,
) {
  return { id, kind, sourceId, occurredAt, updatedAt } as never;
}

describe('A20.06 (#248): incremental sync, 48h overlap, daily 7d reconcile & checkpoints', () => {
  it('uses 48h overlap in sync mode and 7d default in reconcile mode', async () => {
    const windows: Array<{ mode: string; from: string; to: string }> = [];
    const collector: Collector = {
      name: 'probe',
      kind: 'commits',
      kinds: ['commit.authored'],
      async collect(req) {
        windows.push({ mode: 'call', from: req.window.from, to: req.window.to });
        return { events: [], remove: [], cursor: null, gaps: [] };
      },
    };
    const fs = createMemoryFs();
    const baseCfg: Partial<PipelineConfig> = {
      collectors: [collector],
      sources: [{ id: SRC[0]!.id, kinds: ['commits'] }],
      authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
      now: () => T0,
    };
    await runPipeline(cfg(fs, baseCfg));
    await runPipeline(cfg(fs, { ...baseCfg, now: () => T0 + 5 * 60_000 }));

    // Second sync window must start at coveredThrough (T0) - 48h.
    expect(windows[1]!.from).toBe(new Date(T0 - 48 * HOUR).toISOString());

    await runPipeline(cfg(fs, { ...baseCfg, mode: 'reconcile', now: () => T0 + 10 * 60_000 }));
    const recSpanMs = Date.parse(windows[2]!.to) - Date.parse(windows[2]!.from);
    expect(recSpanMs).toBe(7 * DAY);
  });

  it('runs daily 7d reconciliation automatically once per 24h in sync mode without re-running every 5m', async () => {
    let calls = 0;
    const collector: Collector = {
      name: 'daily',
      kind: 'commits',
      kinds: ['commit.authored'],
      async collect(req) {
        req.budget.charge('rest', 1);
        calls++;
        return { events: [], remove: [], cursor: null, gaps: [] };
      },
    };
    const fs = createMemoryFs();
    const mk = (t: number) =>
      cfg(fs, {
        collectors: [collector],
        sources: [{ id: SRC[0]!.id, kinds: ['commits'] }],
        authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
        dailyReconcile: { days: 7, intervalMs: DAY },
        now: () => t,
      });

    const r1 = await runPipeline(mk(T0));
    expect(r1.reconcile).toBeDefined();
    expect(calls).toBe(2); // 1 sync + 1 initial daily reconcile

    const r2 = await runPipeline(mk(T0 + 5 * 60_000));
    expect(r2.reconcile).toBeUndefined();
    expect(calls).toBe(3); // 1 sync only (reconcile skipped within 24h)

    const r3 = await runPipeline(mk(T0 + DAY + 60_000));
    expect(r3.reconcile).toBeDefined();
    expect(calls).toBe(5); // 1 sync + 1 daily reconcile after 24h
  });

  it('halts on stagnant cursor without advancing checkpoint and resumes partial runs without duplicates', async () => {
    let failStagnant = true;
    const collector: Collector = {
      name: 'resumable',
      kind: 'commits',
      kinds: ['commit.authored'],
      async collect(req) {
        req.budget.charge('rest', 1);
        if (failStagnant) {
          if (req.cursor === null) {
            return {
              events: [ev('c1', 'commit.authored', req.sourceId, '2026-12-08T01:00:00Z')],
              remove: [],
              cursor: 'p2',
              gaps: [],
            };
          }
          return { events: [], remove: [], cursor: 'p2', gaps: [] }; // stagnant cursor!
        }
        return {
          events: [ev('c2', 'commit.authored', req.sourceId, '2026-12-08T02:00:00Z')],
          remove: [],
          cursor: null,
          gaps: [],
        };
      },
    };
    const fs = createMemoryFs();
    const mk = (t: number) =>
      cfg(fs, {
        collectors: [collector],
        sources: [{ id: SRC[0]!.id, kinds: ['commits'] }],
        authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
        now: () => t,
      });

    const rFail = await runPipeline(mk(T0));
    expect(rFail.exitCode).toBe(2);
    expect(rFail.codes).toContain('no-progress');

    const store1 = await openStore(fs, { owner: 'read', methodologyVersion: 'm1', now: () => T0 });
    const cp1 = await store1.loadCheckpoint('resumable', SRC[0]!.id);
    await store1.close();
    expect(cp1?.state).toBe('failed');
    expect(cp1?.coveredThrough).toBeNull();
    expect(cp1?.cursor).toContain('#p2');

    failStagnant = false;
    const rOk = await runPipeline(mk(T0 + 5 * 60_000));
    expect(rOk.exitCode).toBe(0);
    expect(rOk.changes).toEqual({ added: 1, updated: 0, removed: 0 });

    // Idempotent repeat with no new events
    const rIdle = await runPipeline(mk(T0 + 10 * 60_000));
    expect(rIdle.exitCode).toBe(0);
    expect(rIdle.changes).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(rIdle.publish?.change).toBe('status-only');
    expect(rIdle.requests).toBe(1);
  });

  it('matches full vs incremental aggregation for late events, merged old PRs, reopened issues, and revocation', async () => {
    const oldPrCreated = ev('pr:1:created', 'pr.created', SRC[0]!.id, '2026-11-15T10:00:00Z');
    const latePrMerged = ev(
      'pr:1:merged',
      'pr.merged.by-me',
      SRC[0]!.id,
      '2026-12-08T02:00:00Z',
      '2026-12-08T02:00:00Z',
    );
    const issueReopened = ev(
      'iss:1:reopened:1',
      'issue.reopened.by-me',
      SRC[0]!.id,
      '2026-12-08T02:30:00Z',
    );
    const allEvents = [oldPrCreated, latePrMerged, issueReopened];

    // Incremental path: initial backfill/sync had oldPrCreated, later sync picks up latePrMerged + issueReopened
    const fsInc = createMemoryFs();
    let phase = 1;
    const incCollector: Collector = {
      name: 'mix',
      kind: 'prs',
      kinds: ['pr.created', 'pr.merged.by-me', 'issue.reopened.by-me'],
      async collect(req) {
        req.budget.charge('rest', 1);
        const pool = phase === 1 ? [oldPrCreated] : allEvents;
        return {
          events: pool.filter(
            (e: any) => e.updatedAt >= req.window.from && e.updatedAt <= req.window.to,
          ),
          remove: [],
          cursor: null,
          gaps: [],
        };
      },
    };
    await runPipeline(
      cfg(fsInc, {
        collectors: [incCollector],
        sources: [{ id: SRC[0]!.id, kinds: ['prs'] }],
        authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
        initialDays: 30,
        now: () => T0 - 2 * HOUR,
      }),
    );
    phase = 2;
    await runPipeline(
      cfg(fsInc, {
        collectors: [incCollector],
        sources: [{ id: SRC[0]!.id, kinds: ['prs'] }],
        authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
        dailyReconcile: { days: 7, intervalMs: 0 },
        now: () => T0,
      }),
    );

    // Full path at T0
    const fsFull = createMemoryFs();
    await runPipeline(
      cfg(fsFull, {
        collectors: [incCollector],
        sources: [{ id: SRC[0]!.id, kinds: ['prs'] }],
        authorization: { collect: new Set([SRC[0]!.id]), disclose: new Set([SRC[0]!.id]) },
        initialDays: 30,
        now: () => T0,
      }),
    );

    const incApproved = JSON.parse(fsInc.files.get('published/approved.json')!);
    const fullApproved = JSON.parse(fsFull.files.get('published/approved.json')!);
    expect(incApproved.periods).toEqual(fullApproved.periods);
    expect(incApproved.sync.lastAttemptAt).toBe(iso(T0));
    expect(incApproved.sync.lastFullReconcileAt).toBe(iso(T0));

    // Revocation removes unauthorized source from approved dataset
    const rev = await runPipeline(
      cfg(fsInc, {
        collectors: [incCollector],
        sources: [{ id: SRC[0]!.id, kinds: ['prs'] }],
        authorization: { collect: new Set(ids(SRC)), disclose: new Set() },
        now: () => T0 + 5 * 60_000,
      }),
    );
    expect(rev.publish?.change).toBe('authorization');
  });

  it('F2: binds dailyReconcile to each (collector, source) pair in both orders and keeps reconcileFull false on partial subset', async () => {
    for (const failingId of [SRC[0]!.id, SRC[1]!.id]) {
      const reconciledSources: string[] = [];
      const seenSync = new Set<string>();
      const collector: Collector = {
        name: 'pair-check',
        kind: 'commits',
        kinds: ['commit.authored'],
        async collect(req) {
          req.budget.charge('rest', 1);
          const spanMs = Date.parse(req.window.to) - Date.parse(req.window.from);
          const isReconcile = spanMs === 7 * DAY;
          if (isReconcile) {
            reconciledSources.push(req.sourceId);
            return { events: [], remove: [], cursor: null, gaps: [] };
          }
          seenSync.add(req.sourceId);
          if (req.sourceId === failingId) throw new Error('upstream-down');
          return { events: [], remove: [], cursor: null, gaps: [] };
        },
      };
      const fs = createMemoryFs();
      const healthyId = failingId === SRC[0]!.id ? SRC[1]!.id : SRC[0]!.id;
      const r1 = await runPipeline(
        cfg(fs, {
          collectors: [collector],
          sources: [
            { id: SRC[0]!.id, kinds: ['commits'] },
            { id: SRC[1]!.id, kinds: ['commits'] },
          ],
          authorization: { collect: ids(SRC), disclose: ids(SRC) },
          dailyReconcile: { days: 7, intervalMs: DAY },
          now: () => T0,
        }),
      );
      expect(seenSync.has(SRC[0]!.id) && seenSync.has(SRC[1]!.id)).toBe(true);
      expect(reconciledSources).toEqual([healthyId]);
      const approved = JSON.parse(fs.files.get('published/approved.json')!);
      expect(approved.sync.lastFullReconcileAt).toBeNull();
      expect(r1.exitCode).toBe(2);
    }
  });
});
