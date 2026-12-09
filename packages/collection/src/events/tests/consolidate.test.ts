import { describe, expect, it } from 'vitest';
import { mergeEventAttributes, planCanonicalConsolidation } from '../consolidate.js';
import type { NormalizedEvent } from '../events.js';

const baseEvent = (over: Partial<NormalizedEvent> = {}): NormalizedEvent => ({
  id: 'commit.authored:repo:1:commit:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  kind: 'commit.authored',
  occurredAt: '2026-11-15T10:00:00Z',
  sourceId: 'repo:1',
  updatedAt: '2026-11-15T10:00:00Z',
  ...over,
});

describe('mergeEventAttributes', () => {
  it('preserves cf2 code and sourceClass when a newer observation omits them', () => {
    const existing = baseEvent({
      sourceClass: 'own-personal',
      code: {
        rawAdded: 10,
        rawRemoved: 2,
        adjAdded: 8,
        adjRemoved: 2,
        filterVersion: 'cf2',
        methodologyVersion: 'm1',
      },
    });
    const incoming = baseEvent({ updatedAt: '2026-11-16T10:00:00Z' });
    const { merged, conflicts } = mergeEventAttributes(existing, incoming);
    expect(conflicts).toHaveLength(0);
    expect(merged.updatedAt).toBe('2026-11-16T10:00:00Z');
    expect(merged.sourceClass).toBe('own-personal');
    expect(merged.code?.filterVersion).toBe('cf2');
  });

  it('prefers cf2 over cf1 and enforces fail-closed revocation on sourceClass', () => {
    const existing = baseEvent({
      sourceClass: 'third-party-public',
      code: {
        rawAdded: 10,
        rawRemoved: 2,
        adjAdded: 10,
        adjRemoved: 2,
        filterVersion: 'cf1',
        methodologyVersion: 'm1',
      },
    });
    const incoming = baseEvent({
      sourceClass: 'third-party',
      code: {
        rawAdded: 10,
        rawRemoved: 2,
        adjAdded: 5,
        adjRemoved: 1,
        filterVersion: 'cf2',
        methodologyVersion: 'm1',
      },
    });
    const { merged, conflicts } = mergeEventAttributes(existing, incoming);
    expect(conflicts).toHaveLength(0);
    expect(merged.sourceClass).toBe('third-party');
    expect(merged.code?.filterVersion).toBe('cf2');
  });
});

describe('planCanonicalConsolidation', () => {
  it('reconciles official vs official-public overlap, legacy issue close IDs, and SHA duplicates', () => {
    const sha = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const base: NormalizedEvent[] = [
      baseEvent({
        id: `commit.authored:account:me:commit:${sha}`,
        sourceId: 'account:me',
        sourceClass: 'own-personal',
      }),
      {
        id: 'contribution.official:official:me:2026-10-01',
        kind: 'contribution.official',
        occurredAt: '2026-10-01T00:00:00Z',
        sourceId: 'official:me',
        updatedAt: '2026-10-01T00:00:00Z',
        day: '2026-10-01',
        count: 4,
      },
      {
        id: 'issue.closed.authored:account:me:1234567890',
        kind: 'issue.closed.authored',
        occurredAt: '2026-10-02T12:00:00Z',
        sourceId: 'account:me',
        updatedAt: '2026-10-02T12:00:00Z',
      },
    ];
    const incoming: NormalizedEvent[] = [
      baseEvent({
        id: `commit.authored:repo:99:commit:${sha}`,
        sourceId: 'repo:99',
        code: {
          rawAdded: 20,
          rawRemoved: 5,
          adjAdded: 15,
          adjRemoved: 5,
          filterVersion: 'cf2',
          methodologyVersion: 'm1',
        },
      }),
      {
        id: 'contribution.official:official-public:me:2026-10-01',
        kind: 'contribution.official',
        occurredAt: '2026-10-01T00:00:00Z',
        sourceId: 'official-public:me',
        updatedAt: '2026-10-02T00:00:00Z',
        day: '2026-10-01',
        count: 3,
      },
      {
        id: 'issue.closed.authored:repo:99:11111111111111',
        kind: 'issue.closed.authored',
        occurredAt: '2026-10-02T12:00:00Z',
        sourceId: 'repo:99',
        updatedAt: '2026-10-02T12:00:00Z',
      },
    ];

    const plan = planCanonicalConsolidation(base, incoming, {
      legacyIssueCloseMap: new Map([
        [
          'issue.closed.authored:account:me:1234567890',
          'issue.closed.authored:repo:99:11111111111111',
        ],
      ]),
    });

    expect(plan.stats.deduplicated).toBe(3);
    expect(plan.removals.map((r) => r.id)).toEqual([
      `commit.authored:account:me:commit:${sha}`,
      'contribution.official:official:me:2026-10-01',
      'issue.closed.authored:account:me:1234567890',
    ]);
    const keptCommit = plan.upserts.find((u) => u.kind === 'commit.authored');
    expect(keptCommit?.sourceId).toBe('repo:99');
    expect(keptCommit?.sourceClass).toBe('own-personal');
    expect(keptCommit?.code?.filterVersion).toBe('cf2');
  });

  it('produces identical output regardless of incoming order and marks partition moves', () => {
    const a = baseEvent({
      id: 'pr.created:repo:1:100',
      kind: 'pr.created',
      occurredAt: '2026-10-31T23:00:00Z',
      updatedAt: '2026-10-31T23:00:00Z',
    });
    const b = baseEvent({
      id: 'pr.created:repo:1:101',
      kind: 'pr.created',
      occurredAt: '2026-11-01T01:00:00Z',
      updatedAt: '2026-11-01T01:00:00Z',
    });
    const movedA = { ...a, occurredAt: '2026-11-01T00:05:00Z', updatedAt: '2026-11-01T00:05:00Z' };

    const p1 = planCanonicalConsolidation([a], [movedA, b]);
    const p2 = planCanonicalConsolidation([a], [b, movedA]);
    expect(p1).toEqual(p2);
    expect(p1.stats.partitionMoved).toBe(1);
    expect(p1.removals).toEqual([{ id: a.id, occurredAt: '2026-10-31T23:00:00Z' }]);
  });
});
