import { describe, expect, it } from 'vitest';
import { mergeEventAttributes } from '../consolidate.js';
import type { NormalizedEvent } from '../events.js';

const baseEvent = (over: Partial<NormalizedEvent> = {}): NormalizedEvent => ({
  id: 'commit.authored:repo:1:commit:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  kind: 'commit.authored',
  occurredAt: '2026-11-15T10:00:00Z',
  sourceId: 'repo:1',
  updatedAt: '2026-11-15T10:00:00Z',
  ...over,
});

describe('mergeEventAttributes: pickSourceClass provenance & lock safety (F01)', () => {
  it('never promotes third-party without explicit authorized proof (equal timestamp, open conflict, unauthorized proof)', () => {
    const legacy = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'third-party',
      updatedAt: '2026-11-15T10:00:00Z',
    });
    const candidate = baseEvent({
      sourceId: 'account:me',
      sourceClass: 'own-personal',
      sourceRef: 'own:1234567890abcdef',
      updatedAt: '2026-12-08T10:00:00Z',
    });

    const noProof = mergeEventAttributes(legacy, candidate);
    expect(noProof.merged.sourceClass).toBe('third-party');

    const equalTs = mergeEventAttributes(legacy, { ...candidate, updatedAt: legacy.updatedAt });
    expect(equalTs.merged.sourceClass).toBe('third-party');

    const locked = mergeEventAttributes(legacy, candidate, {
      openConflictIds: new Set([legacy.id]),
    });
    expect(locked.merged.sourceClass).toBe('third-party');
    expect(locked.conflicts.some((c) => c.kind === 'source-class')).toBe(true);

    const unauth = mergeEventAttributes(legacy, candidate, {
      resolvedConflicts: new Map([
        [legacy.id, { sourceClass: 'own-personal', authorized: false, reason: 'unverified' }],
      ]),
    });
    expect(unauth.merged.sourceClass).toBe('third-party');

    const missingRef = mergeEventAttributes(
      legacy,
      { ...candidate, sourceRef: undefined },
      {
        resolvedConflicts: new Map([
          [legacy.id, { sourceClass: 'org-authorized', authorized: true, reason: 'missing-ref' }],
        ]),
      },
    );
    expect(missingRef.merged.sourceClass).toBe('third-party');

    const proven = mergeEventAttributes(legacy, candidate, {
      resolvedConflicts: new Map([
        [
          legacy.id,
          {
            sourceClass: 'own-personal',
            sourceRef: 'own:1234567890abcdef',
            authorized: true,
            reason: 'verified-api-provenance',
            resolvedAt: '2026-12-10T12:00:00Z',
          },
        ],
      ]),
    });
    expect(proven.conflicts).toHaveLength(0);
    expect(proven.merged.sourceClass).toBe('own-personal');
    expect(proven.merged.sourceRef).toBe('own:1234567890abcdef');
  });
});
