import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { openStateFs, withStateLock } from '@byetevinn/storage';
import { confirmInvalidated } from '../../apps/collector/src/publication/disclosure.js';
import { hasPendingPublication, inspectPublicationState } from '../ops/pending-publish.js';

const HEX = 'a'.repeat(64);
const SHA1 = '1'.repeat(40);

function makeDisclosedEnvelope(dataset: unknown, state: 'disclosed' | 'invalidated' = 'disclosed') {
  return JSON.stringify({
    record: {
      version: 1,
      sequence: 1,
      snapshotSha256: HEX,
      manifestSha256: HEX,
      authorizationHash: HEX,
      methodologyVersion: '1.0.0',
      at: '2026-12-09T10:00:00Z',
      commit: SHA1,
      state,
    },
    dataset,
  });
}

describe('F2: inspectPublicationState & hasPendingPublication (real SQLite)', () => {
  it('does not create an empty state.sqlite on an uninitialized directory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-pending-empty-'));
    try {
      const st = await inspectPublicationState(dir);
      expect(st).toEqual({
        pending: false,
        invalidationPending: false,
        contentChanged: false,
        needsPublish: false,
      });
      expect(existsSync(join(dir, 'state.sqlite'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('distinguishes identical/status-only vs content change, pending, invalidation, and corruption in state.sqlite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-pending-sqlite-'));
    try {
      const base = syntheticDataset();
      const fs1 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs1.writeAtomic('published/approved.json', JSON.stringify(base));
      await fs1.close?.();
      expect(await hasPendingPublication(dir)).toBe(true);

      // Same dataset inside disclosed envelope -> NO push needed (even though raw sha256 differs!).
      const fs2 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs2.writeAtomic('published/disclosed.json', makeDisclosedEnvelope(base, 'disclosed'));
      await fs2.close?.();
      expect(await inspectPublicationState(dir)).toEqual({
        pending: false,
        invalidationPending: false,
        contentChanged: false,
        needsPublish: false,
      });

      // Status-only timestamp change (1s later, failed attempt) -> still NO push of aggregates needed.
      const nextIso = new Date(Date.parse(base.generatedAt) + 1000).toISOString();
      const statusOnly = {
        ...base,
        generatedAt: nextIso,
        sync: { ...base.sync, state: 'failed' as const, lastAttemptAt: nextIso },
      };
      const fs3 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs3.writeAtomic('published/approved.json', JSON.stringify(statusOnly));
      await fs3.close?.();
      expect((await inspectPublicationState(dir)).needsPublish).toBe(false);

      // Relevant content change -> contentChanged: true, needsPublish: true.
      const changed = structuredClone(base);
      changed.languages = [];
      const fs4 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs4.writeAtomic('published/approved.json', JSON.stringify(changed));
      await fs4.close?.();
      expect((await inspectPublicationState(dir)).contentChanged).toBe(true);
      expect(await hasPendingPublication(dir)).toBe(true);

      // Reset approved to base, add in-flight invalidation -> invalidationPending: true.
      const fs5 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs5.writeAtomic('published/approved.json', JSON.stringify(base));
      await fs5.writeAtomic(
        'published/invalidation.json',
        JSON.stringify({ version: 1, at: '2026-12-09T12:05:00Z', reason: 'manual' }),
      );
      await fs5.close?.();
      expect((await inspectPublicationState(dir)).invalidationPending).toBe(true);

      // Once disclosed.record.state === 'invalidated' and approved removed -> withdrawal complete.
      const fs6 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs6.remove('published/approved.json');
      await withStateLock(fs6, 'test', Date.now, (locked) =>
        confirmInvalidated(locked, SHA1, '2026-12-09T12:06:00Z'),
      );
      await fs6.close?.();
      expect((await inspectPublicationState(dir)).invalidationPending).toBe(false);
      expect((await inspectPublicationState(dir)).needsPublish).toBe(false);

      // Corrupted state fails closed.
      const fs7 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs7.writeAtomic('published/disclosed.json', '{corrupt');
      await fs7.close?.();
      await expect(inspectPublicationState(dir)).rejects.toThrow(/publication-state-corrupt/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
