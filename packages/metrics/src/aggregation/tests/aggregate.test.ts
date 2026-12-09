import { describe, expect, it } from 'vitest';
import {
  affectedDays,
  daysOf,
  fullAggregate,
  incrementalAggregate,
  spDay,
  type DayState,
  type EventLike,
} from '../../index.js';
import { ev, rng, synthetic } from '../../../tests/helpers/testkit.js';

const START = Date.parse('2025-11-01T00:00:00Z');
const snapshot = (s: DayState): string =>
  JSON.stringify([...s.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));

/** Applies a change set to an event store and updates the aggregate incrementally. */
function applyIncremental(
  state: DayState,
  store: Map<string, EventLike>,
  upsert: EventLike[],
  remove: string[],
): DayState {
  const before = [...store.values()];
  for (const id of remove) store.delete(id);
  for (const e of upsert) {
    const old = store.get(e.id);
    if (!old || old.updatedAt <= e.updatedAt) store.set(e.id, e);
  }
  const after = [...store.values()];
  const days = affectedDays(before, after);
  return incrementalAggregate(state, days, (ds) =>
    after.filter((e) => daysOf(e).some((d) => ds.has(d))),
  );
}

describe('day semantics and boundaries', () => {
  it('uses the America/Sao_Paulo day for UTC timestamps', () => {
    expect(spDay('2026-01-01T02:59:59Z')).toBe('2025-12-31');
    expect(spDay('2026-01-01T03:00:00Z')).toBe('2026-01-01');
    expect(spDay('2026-03-01T02:59:59Z')).toBe('2026-02-28');
    expect(spDay('2024-03-01T02:59:59Z')).toBe('2024-02-29'); // leap day
    expect(spDay('2024-02-29T23:59:59Z')).toBe('2024-02-29');
    expect(spDay('2026-12-31T23:59:59Z')).toBe('2026-12-31');
  });
  it('keeps the official calendar date verbatim (not reinterpreted as UTC)', () => {
    const e = ev('contribution.official', '2026-01-02T00:00:00Z', { day: '2026-01-01', count: 3 });
    expect(daysOf(e)).toEqual(['2026-01-01']);
    expect(fullAggregate([e]).get('2026-01-01')?.official).toBe(3);
  });
  it('keeps the merge cohort on the creation day and the merge on its own day', () => {
    const created = ev('pr.created', '2026-01-30T12:00:00Z', { mergedAt: '2026-02-02T12:00:00Z' });
    const merged = ev('pr.merged.authored', '2026-02-02T12:00:00Z', { cycleSeconds: 259200 });
    const s = fullAggregate([created, merged]);
    expect(s.get('2026-02-02')?.prsMergedAuthored).toBe(1);
    expect(s.get('2026-01-30')?.cohortMerged).toBe(1);
    expect(daysOf(merged)).toEqual(['2026-02-02']);
  });
});

describe('historical timezone in buckets', () => {
  it('groups by the real local date across DST (2018) and stays stable across the offset change', () => {
    const e1 = ev('commit.authored', '2018-12-15T02:30:00Z'); // 00:30 local at -02:00
    const e2 = ev('commit.authored', '2018-12-15T01:30:00Z'); // 23:30 local the day before
    const e3 = ev('commit.authored', '2019-02-17T02:30:00Z'); // repeated hour at the end of DST
    const s = fullAggregate([e1, e2, e3]);
    expect(s.get('2018-12-15')?.commits).toBe(1);
    expect(s.get('2018-12-14')?.commits).toBe(1);
    expect(s.get('2019-02-16')?.commits).toBe(1);
  });
});

describe('incremental equals full', () => {
  const all = synthetic(1500, 7, START, 120);
  const reference = snapshot(fullAggregate(all));

  it('batches in order', () => {
    let state: DayState = new Map();
    const store = new Map<string, EventLike>();
    for (let i = 0; i < all.length; i += 100)
      state = applyIncremental(state, store, all.slice(i, i + 100), []);
    expect(snapshot(state)).toBe(reference);
  });

  it('batches out of order and re-execution (idempotent)', () => {
    const r = rng(3);
    const shuffled = [...all].sort(() => r() - 0.5);
    let state: DayState = new Map();
    const store = new Map<string, EventLike>();
    for (let i = 0; i < shuffled.length; i += 97)
      state = applyIncremental(state, store, shuffled.slice(i, i + 97), []);
    expect(snapshot(state)).toBe(reference);
    state = applyIncremental(state, store, shuffled.slice(0, 500), []);
    expect(snapshot(state)).toBe(reference);
  });

  it('late events, corrections and removals', () => {
    const store = new Map<string, EventLike>();
    let state = applyIncremental(new Map(), store, all.slice(0, 1000), []);
    state = applyIncremental(state, store, all.slice(1000), []); // late arrivals
    const corrected = all.slice(10, 20).map((e) => ({
      ...e,
      occurredAt: '2025-12-24T15:00:00Z',
      updatedAt: '2026-06-01T00:00:00Z',
    }));
    const removed = all.slice(30, 50).map((e) => e.id);
    state = applyIncremental(state, store, corrected, removed);
    const finalEvents = [...store.values()];
    expect(finalEvents).toHaveLength(all.length - 20);
    expect(snapshot(state)).toBe(snapshot(fullAggregate(finalEvents)));
    // A stale copy of a removed/corrected event must not change anything.
    const again = applyIncremental(state, store, [all[10]!], []);
    expect(snapshot(again)).toBe(snapshot(state));
  });

  it('rebuilds only the affected days', () => {
    const store = new Map<string, EventLike>(all.map((e) => [e.id, e]));
    const extra = ev('commit.authored', '2026-01-15T15:00:00Z', {
      code: { rawAdded: 1, rawRemoved: 0, adjAdded: 1, adjRemoved: 0 },
    });
    const days = affectedDays([...store.values()], [...store.values(), extra]);
    expect([...days]).toEqual(['2026-01-15']);
  });
});

describe('RN04 & RN05: active days, excluded merges, and cf2 validation', () => {
  it('activates days for all eligible actions including by-me merges, closings, and reopenings', () => {
    const s = fullAggregate([
      ev('pr.merged.by-me', '2026-03-01T15:00:00Z'),
      ev('pr.reopened.by-me', '2026-03-02T15:00:00Z'),
      ev('issue.closed.by-me', '2026-03-03T15:00:00Z'),
      ev('issue.reopened.by-me', '2026-03-04T15:00:00Z'),
      ev('contribution.official', '2026-03-05T15:00:00Z', { day: '2026-03-05', count: 0 }),
    ]);
    expect(s.get('2026-03-01')?.active).toBe(true);
    expect(s.get('2026-03-02')?.active).toBe(true);
    expect(s.get('2026-03-03')?.active).toBe(true);
    expect(s.get('2026-03-04')?.active).toBe(true);
    expect(s.get('2026-03-05')?.active).toBe(false);
  });

  it('ignores legacy/incompatible cf2 stats and merge-excluded code without dropping commits', () => {
    const mergeSha = 'a'.repeat(40);
    const validSha = 'b'.repeat(40);
    const legacySha = 'c'.repeat(40);
    const opts = {
      codeFilterVersion: 'cf2',
      codeFilterRevision: 'rev1',
      methodologyVersion: 'm1',
      excludedMergeShas: new Set([mergeSha]),
    };
    const events: EventLike[] = [
      {
        id: `commit.authored:repo:1:${mergeSha}`,
        kind: 'commit.authored',
        occurredAt: '2026-04-01T15:00:00Z',
        updatedAt: '2026-04-01T15:00:00Z',
        sourceId: 'repo:1',
        code: {
          rawAdded: 500,
          rawRemoved: 100,
          adjAdded: 500,
          adjRemoved: 100,
          filterVersion: 'cf2',
          methodologyVersion: 'm1',
        },
      },
      {
        id: `commit.authored:repo:1:${validSha}`,
        kind: 'commit.authored',
        occurredAt: '2026-04-01T16:00:00Z',
        updatedAt: '2026-04-01T16:00:00Z',
        sourceId: 'repo:1',
        code: {
          rawAdded: 20,
          rawRemoved: 5,
          adjAdded: 15,
          adjRemoved: 5,
          filterVersion: 'cf2',
          filterRevision: 'rev1',
          methodologyVersion: 'm1',
          languages: { TypeScript: 20 },
          unclassifiedLines: 0,
        },
      },
      {
        id: `commit.authored:repo:1:${legacySha}`,
        kind: 'commit.authored',
        occurredAt: '2026-04-02T15:00:00Z',
        updatedAt: '2026-04-02T15:00:00Z',
        sourceId: 'repo:1',
        code: {
          rawAdded: 10,
          rawRemoved: 2,
          adjAdded: 10,
          adjRemoved: 2,
          filterVersion: 'cf1',
          methodologyVersion: 'm1',
        },
      },
    ];
    const s = fullAggregate(events, opts);
    const d1 = s.get('2026-04-01')!;
    expect(d1.commits).toBe(2);
    expect(d1.commitsWithCode).toBe(1);
    expect(d1.commitsCodeExcluded).toBe(1);
    expect(d1.code).toEqual({ rawAdded: 20, rawRemoved: 5, adjAdded: 15, adjRemoved: 5 });
    const d2 = s.get('2026-04-02')!;
    expect(d2.commits).toBe(1);
    expect(d2.commitsWithCode).toBe(0);
    expect(d2.commitsCodeExcluded).toBe(0);
    expect(d2.code).toEqual({ rawAdded: 0, rawRemoved: 0, adjAdded: 0, adjRemoved: 0 });
  });
});
