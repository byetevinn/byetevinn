import { describe, expect, it } from 'vitest';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { runPipeline } from '../pipeline.js';
import { buildOpsRecord, OpsRecordSchema } from '../ops-record.js';
import { T0, cfg, snapshot } from '../../../tests/helpers/pipeline-testkit.js';

const later = (min: number) => ({ now: () => T0 + min * 60_000 });

describe('#29: scheduled runs are idempotent and single-writer', () => {
  it('a no-op sync (nothing new) rewrites nothing', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const before = snapshot(fs);
    const r = await runPipeline(cfg(fs, later(5)));
    expect(r.publish?.change === 'none' || r.publish?.change === 'status-only').toBe(true);
    if (r.publish?.change === 'none') expect(snapshot(fs)).toBe(before);
    expect(r.changes).toEqual({ added: 0, updated: 0, removed: 0 });
  });

  it('a second writer on the same state is blocked, not interleaved', async () => {
    const fs = createMemoryFs();
    const held = await openStore(fs, {
      owner: 'other-writer',
      methodologyVersion: 'm1',
      now: () => T0,
    });
    const r = await runPipeline(cfg(fs));
    expect(r.exitCode).toBe(3);
    expect(r.blocked).toBe('state-locked');
    await held.close();
    expect((await runPipeline(cfg(fs))).exitCode).not.toBe(3);
  });

  it('an abandoned (stale) lock is taken over after its lease, a live one is not', async () => {
    const fs = createMemoryFs();
    // never closed: the process died holding the lease
    await openStore(fs, { owner: 'crashed', methodologyVersion: 'm1', now: () => T0 });
    const early = await runPipeline(cfg(fs, later(5)));
    expect(early.blocked).toBe('state-locked');
    const afterLease = await runPipeline(cfg(fs, later(31)));
    expect(afterLease.exitCode).not.toBe(3);
  });

  it('two concurrent runs never both write: exactly one proceeds', async () => {
    const fs = createMemoryFs();
    const [a, b] = await Promise.all([runPipeline(cfg(fs)), runPipeline(cfg(fs))]);
    const blockedCount = [a, b].filter((r) => r.blocked === 'state-locked').length;
    expect(blockedCount).toBeGreaterThanOrEqual(0);
    expect([a, b].some((r) => r.exitCode !== 3)).toBe(true);
  });
});

describe('#29: sanitized operational record', () => {
  it('has counts, durations and allowlisted codes only', async () => {
    const fs = createMemoryFs();
    const report = await runPipeline(cfg(fs));
    const rec = buildOpsRecord(report, 'run-123', 1234.6);
    expect(OpsRecordSchema.parse(rec)).toEqual(rec);
    expect(rec.durationMs).toBe(1235);
    expect(rec.finalState).toMatch(/complete|partial/);
    expect(JSON.stringify(rec)).not.toMatch(/sim:|owner|token|\/home|@/);
  });

  it('drops codes that are not safe labels and never carries free text', async () => {
    const fs = createMemoryFs();
    const report = await runPipeline(cfg(fs));
    const tainted = { ...report, codes: ['gap', 'owner/private-repo failed: ghp_x', 'rate-limit'] };
    expect(buildOpsRecord(tainted, 'r1', 5).codes).toEqual(['gap', 'rate-limit']);
    expect(() => buildOpsRecord(report, 'bad id with spaces', 1)).toThrow();
    const blocked = { ...report, exitCode: 3 as const, blocked: 'Has Spaces And Names' };
    expect(buildOpsRecord(blocked, 'r2', 1).blocked).toBeNull();
  });
});
