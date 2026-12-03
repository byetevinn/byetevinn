import { describe, expect, it } from 'vitest';
import { budgetedTransport, createBudget, createGithubClient } from '@byetevinn/github-client';
import { createMemoryFs, openStore } from '@byetevinn/storage';
import { commitsCollector } from '../../collectors/github/commits.js';
import { commit, detail, fakeGithub, type FakeState } from '../../../tests/helpers/fake-github.js';
import { runPipeline } from '../pipeline.js';
import { simulatedCollector } from '../../collectors/simulation/simulate.js';
import type { CollectRequest, CollectResult, Collector, Gap } from '../../collectors/types.js';
import { T0, allEvents, approved, cfg } from '../../../tests/helpers/pipeline-testkit.js';

const retry = { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 };
const who = { login: 'me', emails: [], excludedLogins: [] };

function githubCommits(s: FakeState, budget: ReturnType<typeof createBudget>) {
  const client = createGithubClient({
    transport: budgetedTransport(fakeGithub(s), budget),
    retry,
  });
  return commitsCollector(client, {
    who,
    methodologyVersion: 'm1',
    nameOf: (id) => s.repos.find((r) => `repo:${r.id}` === id)?.full,
  });
}

describe('F27: mid-page budget pause preserves progress and resumes without loops', () => {
  const multiCommitWorld = (): FakeState => ({
    calls: [],
    repos: [
      {
        id: 1,
        full: 'o/pub',
        commits: [commit('c1'), commit('c2'), commit('c3')],
        details: {
          c1: detail([['a.ts', 1, 0]]),
          c2: detail([['b.ts', 2, 0]]),
          c3: detail([['c.ts', 3, 0]]),
        },
      },
    ],
  });

  const src = [{ id: 'repo:1', kinds: ['commits'] as const }];
  const auth = { collect: new Set(['repo:1']), disclose: new Set(['repo:1']) };

  it('handles budget exhausted before first call without losing prior state', async () => {
    const fs = createMemoryFs();
    const s = multiCommitWorld();
    const r = await runPipeline(
      cfg(fs, {
        sources: src,
        authorization: auth,
        collectors: [githubCommits(s, createBudget(0))],
        sharedBudget: createBudget(0),
      }),
    );
    expect(r.exitCode).toBe(2);
    expect(r.codes).toContain('budget-exhausted');
    expect(s.calls).toHaveLength(0);
  });

  it('persists partial page on budget exhaustion and resumes mid-page across runs', async () => {
    const fs = createMemoryFs();
    const s = multiCommitWorld();

    // Run 1: budget 2 -> 1 list call + 1 detail call (c1); c2 hits budget-exhausted
    const b1 = createBudget(2);
    const r1 = await runPipeline(
      cfg(fs, {
        sources: src,
        authorization: auth,
        collectors: [githubCommits(s, b1)],
        sharedBudget: b1,
      }),
    );
    expect(r1.exitCode).toBe(2);
    expect(r1.codes).toContain('budget-exhausted');
    expect(await allEvents(fs)).toEqual(['commit.authored:global:c1']);

    // Run 2: budget 2 -> 1 list call + 1 detail call (c2); c3 hits budget-exhausted
    s.calls.length = 0;
    const b2 = createBudget(2);
    const r2 = await runPipeline(
      cfg(fs, {
        now: () => T0 + 60_000,
        sources: src,
        authorization: auth,
        collectors: [githubCommits(s, b2)],
        sharedBudget: b2,
      }),
    );
    expect(r2.exitCode).toBe(2);
    expect(s.calls.some((c) => c.includes('/commits/c1'))).toBe(false);
    expect(await allEvents(fs)).toEqual(['commit.authored:global:c1', 'commit.authored:global:c2']);

    // Run 3: budget 10 -> finishes c3 cleanly
    s.calls.length = 0;
    const b3 = createBudget(10);
    const r3 = await runPipeline(
      cfg(fs, {
        now: () => T0 + 120_000,
        sources: src,
        authorization: auth,
        collectors: [githubCommits(s, b3)],
        sharedBudget: b3,
      }),
    );
    expect(r3.byCollector['github-commits']?.complete).toBe(1);
    expect(s.calls.some((c) => c.includes('/commits/c1'))).toBe(false);
    expect(s.calls.some((c) => c.includes('/commits/c2'))).toBe(false);
    expect(await allEvents(fs)).toEqual([
      'commit.authored:global:c1',
      'commit.authored:global:c2',
      'commit.authored:global:c3',
    ]);
    // A subsequent reconciliation covering the window resolves the prior budget gaps (reusing stored code stats).
    s.calls.length = 0;
    const b4 = createBudget(10);
    const r4 = await runPipeline(
      cfg(fs, {
        mode: 'reconcile',
        reconcileDays: 10,
        now: () => T0 + 180_000,
        sources: src,
        authorization: auth,
        collectors: [githubCommits(s, b4)],
        sharedBudget: b4,
      }),
    );
    expect(r4.exitCode).toBe(0);
    expect(s.calls.filter((c) => c.includes('/commits/'))).toHaveLength(0);
  });

  it('rejects a genuinely stuck cursor with no-progress', async () => {
    const fs = createMemoryFs();
    const stuck: Collector = {
      name: 'stuck-commits',
      kind: 'commits',
      kinds: ['commit.authored'],
      async collect(r: CollectRequest): Promise<CollectResult> {
        return {
          events: [],
          remove: [],
          cursor: r.cursor ?? 'p1',
          gaps: [],
        };
      },
    };
    await runPipeline(cfg(fs, { sources: src, authorization: auth, collectors: [stuck] }));
    const r = await runPipeline(
      cfg(fs, {
        now: () => T0 + 60_000,
        sources: src,
        authorization: auth,
        collectors: [stuck],
      }),
    );
    expect(r.codes).toContain('no-progress');
    expect(r.byCollector['stuck-commits']?.failed).toBe(1);
  });
});

describe('F28: gaps are never dropped before full completion or by stale proofs', () => {
  const ONE = {
    sources: [{ id: 'sim:1', kinds: ['commits'] as const }],
    authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
  };
  const GAP: Gap = {
    from: '2026-03-08T00:00:00Z',
    to: '2026-03-08T23:59:59Z',
    reason: 'prior-gap',
  };

  function gappy(gapsByCall: Record<number, Gap[]>, failAt = -1): Collector {
    const inner = simulatedCollector('commits');
    let n = 0;
    return {
      ...inner,
      async collect(r: CollectRequest): Promise<CollectResult> {
        n++;
        if (n === failAt) throw Object.assign(new Error('interrupted'), { kind: 'timeout' });
        const res = await inner.collect(r);
        return { ...res, gaps: [...res.gaps, ...(gapsByCall[n] ?? [])] };
      },
    };
  }

  async function checkpointGaps(fs: ReturnType<typeof createMemoryFs>, name = 'sim-commits') {
    const s = await openStore(fs, {
      owner: 'r',
      methodologyVersion: 'm1',
      now: () => T0 + 10 ** 9,
    });
    const cp = await s.loadCheckpoint(name, 'sim:1');
    await s.close();
    return cp?.gaps ?? [];
  }

  it('preserves prior gap inside new window when the new run is interrupted mid-window', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs, { ...ONE, collectors: [gappy({ 1: [GAP] })], initialDays: 10 }));
    expect(await checkpointGaps(fs)).toHaveLength(1);

    // New sync covers GAP's window, but fails on page 1 -> GAP must NOT be dropped!
    await runPipeline(
      cfg(fs, {
        ...ONE,
        collectors: [gappy({}, 1)],
        initialDays: 10,
        now: () => T0 + 3_600_000,
      }),
    );
    expect(await checkpointGaps(fs)).toHaveLength(1);
    expect(
      approved(fs).coverage.find((c: { source: string }) => c.source === 'commits').status,
    ).not.toBe('complete');
  });

  it('does not let an older reconciliation hide a newer gap', async () => {
    const fs = createMemoryFs();
    // T0: clean reconcile establishes a proof covering the last 5 days
    await runPipeline(
      cfg(fs, { ...ONE, collectors: [gappy({})], mode: 'reconcile', reconcileDays: 5 }),
    );
    // T0 + 1h: sync records a NEW gap inside that same 5-day window
    await runPipeline(
      cfg(fs, {
        ...ONE,
        collectors: [gappy({ 1: [GAP] })],
        now: () => T0 + 3_600_000,
      }),
    );
    const cov = approved(fs).coverage.find((c: { source: string }) => c.source === 'commits');
    expect(cov.status).toBe('partial');
  });
});
