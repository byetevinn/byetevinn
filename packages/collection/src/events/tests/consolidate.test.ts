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

  it('allows newer proven classification with sourceRef to supersede legacy unclassified third-party', () => {
    const legacy = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    const reclassified = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'own-personal',
      sourceRef: 'own:1234567890abcdef',
      updatedAt: '2026-12-08T10:00:00Z',
    });
    const { merged, conflicts } = mergeEventAttributes(legacy, reclassified);
    expect(conflicts).toHaveLength(0);
    expect(merged.sourceClass).toBe('own-personal');
    expect(merged.sourceRef).toBe('own:1234567890abcdef');
  });

  it('fails closed to unknown on conflicting sourceClass or sourceRef even with newer updatedAt', () => {
    const existing = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'own-personal',
      sourceRef: 'ref-a',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    const incoming = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'org-authorized',
      sourceRef: 'ref-b',
      updatedAt: '2026-11-16T10:00:00Z',
    });
    const { merged, conflicts } = mergeEventAttributes(existing, incoming);
    expect(merged.sourceClass).toBe('unknown');
    expect(conflicts.map((c) => c.kind).sort()).toEqual(['source-class', 'source-ref']);
  });
});

describe('planCanonicalConsolidation', () => {
  it('reconciles official vs official-public (preserving divergent private evidence), issue close equivalence, and SHA duplicates', () => {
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
      {
        id: 'issue.closed.authored:account:me:9999999999',
        kind: 'issue.closed.authored',
        occurredAt: '2026-10-03T12:00:00Z',
        sourceId: 'account:me',
        updatedAt: '2026-10-03T12:00:00Z',
        sourceClass: 'own-personal',
      },
      {
        id: 'issue.closed.by-me:repo:99:22222222222222',
        kind: 'issue.closed.by-me',
        occurredAt: '2026-10-02T12:00:00Z',
        sourceId: 'repo:99',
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
      ambiguousIssueCloseIds: new Set(['issue.closed.authored:account:me:9999999999']),
    });

    expect(plan.stats.deduplicated).toBe(3);
    expect(plan.equivalence).toEqual({ resolved: 1, unmatchedLegacy: 0, ambiguous: 1 });
    expect(plan.conflicts.some((c) => c.kind === 'official-count')).toBe(true);
    expect(plan.conflicts.some((c) => c.kind === 'unresolved-equivalence')).toBe(true);
    const amb = plan.upserts.find((u) => u.id === 'issue.closed.authored:account:me:9999999999');
    expect(amb?.sourceClass).toBe('unknown');
    // Authored and by-me remain distinct (RN02)
    expect(plan.removals.some((r) => r.id.startsWith('issue.closed.by-me:'))).toBe(false);
  });

  it('is strictly order-independent on equal-timestamp duplicates and marks partition moves', () => {
    const a1 = baseEvent({
      id: 'commit.authored:account:me:commit:dddddddddddddddddddddddddddddddddddddddd',
      sourceId: 'account:me',
      occurredAt: '2026-10-31T23:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      sourceClass: 'own-personal',
      code: { rawAdded: 10, rawRemoved: 0, adjAdded: 10, adjRemoved: 0, filterVersion: 'cf1' },
    });
    const a2 = baseEvent({
      id: a1.id,
      sourceId: 'account:me',
      occurredAt: '2026-11-01T00:05:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      sourceClass: 'org-authorized',
      code: { rawAdded: 10, rawRemoved: 0, adjAdded: 8, adjRemoved: 0, filterVersion: 'cf2' },
    });

    const p1 = planCanonicalConsolidation([], [a1, a2]);
    const p2 = planCanonicalConsolidation([], [a2, a1]);
    expect(p1).toEqual(p2);
    expect(p1.upserts[0]?.sourceClass).toBe('unknown');
    expect(p1.upserts[0]?.code?.filterVersion).toBe('cf2');
    expect(p1.conflicts.map((c) => c.kind).sort()).toEqual(['occurred-at', 'source-class']);
  });

  it('prevents conflicted unknown promotion by newer updatedAt without authorized proof, while allowing original unknown classification', () => {
    const id = 'commit.authored:account:me:commit:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';
    const originalUnknown = baseEvent({ id, sourceId: 'account:me', sourceClass: 'unknown' });
    const classified = baseEvent({
      id,
      sourceId: 'account:me',
      sourceClass: 'own-personal',
      sourceRef: 'own:1',
      updatedAt: '2026-11-16T10:00:00Z',
    });

    // Original unknown (not in openConflictIds) can be classified by newer observation
    const clean = mergeEventAttributes(originalUnknown, classified);
    expect(clean.merged.sourceClass).toBe('own-personal');
    expect(clean.conflicts).toHaveLength(0);

    // Conflicted unknown (in openConflictIds) stays fail-closed even with newer updatedAt
    const locked = mergeEventAttributes(originalUnknown, classified, {
      openConflictIds: new Set([id]),
    });
    expect(locked.merged.sourceClass).toBe('unknown');
    expect(locked.conflicts.map((c) => c.kind)).toEqual(['source-class']);

    // Unauthorized proof does not clear conflict
    const unauth = mergeEventAttributes(originalUnknown, classified, {
      openConflictIds: new Set([id]),
      resolvedConflicts: new Map([
        [id, { sourceClass: 'own-personal', authorized: false, reason: 'expired' }],
      ]),
    });
    expect(unauth.merged.sourceClass).toBe('unknown');

    // Authorized proof resolves conflict cleanly
    const resolved = mergeEventAttributes(originalUnknown, classified, {
      openConflictIds: new Set([id]),
      resolvedConflicts: new Map([
        [
          id,
          { sourceClass: 'own-personal', sourceRef: 'own:1', authorized: true, reason: 'verified' },
        ],
      ]),
    });
    expect(resolved.merged.sourceClass).toBe('own-personal');
    expect(resolved.conflicts).toHaveLength(0);
  });

  it('blocks unmatched legacy account issue.closed.authored fail-closed and maps timeline targets', () => {
    const unmatched = {
      id: 'issue.closed.authored:account:me:1234567891',
      kind: 'issue.closed.authored' as const,
      occurredAt: '2026-10-05T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'own-personal' as const,
      updatedAt: '2026-10-05T10:00:00Z',
    };
    const mapped = {
      id: 'issue.closed.authored:account:me:1234567892',
      kind: 'issue.closed.authored' as const,
      occurredAt: '2026-10-06T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'own-personal' as const,
      updatedAt: '2026-10-06T10:00:00Z',
    };
    const plan = planCanonicalConsolidation([unmatched, mapped], [], {
      legacyIssueCloseMap: new Map([
        [
          mapped.id,
          {
            canonicalId: 'issue.closed.authored:account:me:12345678901234',
            occurredAt: '2026-10-06T10:00:01Z',
          },
        ],
      ]),
    });
    expect(plan.equivalence).toEqual({ resolved: 1, unmatchedLegacy: 1, ambiguous: 0 });
    const blocked = plan.upserts.find((u) => u.id === unmatched.id);
    expect(blocked?.sourceClass).toBe('unknown');
    const resolved = plan.upserts.find(
      (u) => u.id === 'issue.closed.authored:account:me:12345678901234',
    );
    expect(resolved?.occurredAt).toBe('2026-10-06T10:00:01Z');
    expect(resolved?.sourceClass).toBe('own-personal');
  });

  it('preserves rich base attributes, revocations, and conflict locks when remapping incoming legacy IDs (F-B)', () => {
    const legacyId = 'issue.closed.authored:account:me:1234567893';
    const canonicalId = 'issue.closed.authored:account:me:12345678901235';
    const richBase = {
      id: legacyId,
      kind: 'issue.closed.authored' as const,
      occurredAt: '2026-10-07T10:00:00Z',
      sourceId: 'account:me',
      sourceClass: 'own-personal' as const,
      sourceRef: 'own:1',
      updatedAt: '2026-10-07T10:00:00Z',
    };
    const incompleteIncoming = {
      id: legacyId,
      kind: 'issue.closed.authored' as const,
      occurredAt: '2026-10-07T10:00:00Z',
      sourceId: 'account:me',
      updatedAt: '2026-10-08T10:00:00Z',
    };
    const map = new Map([[legacyId, { canonicalId, occurredAt: '2026-10-07T10:00:02Z' }]]);

    // Target absent: preserves sourceClass + sourceRef from base, applies timeline occurredAt
    const p1 = planCanonicalConsolidation([richBase], [incompleteIncoming], {
      legacyIssueCloseMap: map,
    });
    expect(p1.upserts).toHaveLength(1);
    expect(p1.upserts[0]?.id).toBe(canonicalId);
    expect(p1.upserts[0]?.sourceClass).toBe('own-personal');
    expect(p1.upserts[0]?.sourceRef).toBe('own:1');
    expect(p1.upserts[0]?.occurredAt).toBe('2026-10-07T10:00:02Z');
    expect(p1.removals.map((r) => r.id)).toEqual([legacyId]);

    // Repeat with remapped base: zero upserts/removals
    const pRepeat = planCanonicalConsolidation(p1.upserts, [incompleteIncoming], {
      legacyIssueCloseMap: map,
    });
    expect(pRepeat.upserts).toHaveLength(0);
    expect(pRepeat.removals).toHaveLength(0);

    // Target present with own-personal, base legacy has third-party revocation -> revocation preserved
    const revokedLegacy = { ...richBase, sourceClass: 'third-party' as const };
    const existingCanon = {
      ...richBase,
      id: canonicalId,
      occurredAt: '2026-10-07T10:00:02Z',
      sourceClass: 'own-personal' as const,
    };
    const pRevoked = planCanonicalConsolidation(
      [revokedLegacy, existingCanon],
      [incompleteIncoming],
      {
        legacyIssueCloseMap: map,
      },
    );
    expect(pRevoked.upserts.find((u) => u.id === canonicalId)?.sourceClass).toBe('third-party');

    // Open conflict lock on legacyId propagates to canonicalId
    const pLocked = planCanonicalConsolidation(
      [{ ...richBase, sourceClass: 'unknown' as const }],
      [{ ...incompleteIncoming, sourceClass: 'own-personal' as const }],
      { legacyIssueCloseMap: map, openConflictIds: new Set([legacyId]) },
    );
    expect(pLocked.upserts.find((u) => u.id === canonicalId)?.sourceClass).toBe('unknown');
  });
});
