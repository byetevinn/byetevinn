import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { loadPublicDataset } from '../dataset-client.js';
import { describeSync } from '../sync-info.js';

const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const status =
  (code: number): typeof fetch =>
  async () =>
    new Response('', { status: code });

describe('retention policy for the previous snapshot', () => {
  it.each([429, 500, 502, 503])('keeps the validated snapshot on transient HTTP %i', async (c) => {
    const res = await loadPublicDataset({ fetchImpl: status(c) }, real());
    expect(res.status).toBe('ready');
    expect(res.stale).toBe(true);
    expect(res.errorCode).toBe(`HTTP_${c}`);
  });

  it.each([401, 403, 410])('blocks and drops the previous snapshot on HTTP %i', async (c) => {
    const res = await loadPublicDataset({ fetchImpl: status(c) }, real());
    expect(res.status).toBe('blocked');
    expect(res.dataset).toBeNull();
    expect(res.stale).toBe(false);
  });

  it('other 4xx never reuses the previous snapshot', async () => {
    const res = await loadPublicDataset({ fetchImpl: status(400) }, real());
    expect(res.status).toBe('error');
    expect(res.dataset).toBeNull();
  });

  it('public invalidation marker blocks even when the dataset itself is served (200)', async () => {
    const fetchImpl: typeof fetch = async (input) =>
      String(input).endsWith('status.json')
        ? new Response(
            JSON.stringify({
              schemaVersion: '1.0.0',
              snapshotSha256: 'a'.repeat(64),
              invalidated: true,
            }),
            { status: 200 },
          )
        : new Response(JSON.stringify(real()), { status: 200 });
    const res = await loadPublicDataset(
      { fetchImpl, url: '/data/approved.json', statusUrl: '/data/status.json' },
      real(),
    );
    expect(res.status).toBe('blocked');
    expect(res.errorCode).toBe('INVALIDATED');
    expect(res.dataset).toBeNull();
  });

  it('timeout is transient; an external abort is surfaced to the caller (superseded)', async () => {
    const hang: typeof fetch = (_i, init) =>
      new Promise((_r, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
        );
      });
    const timeout = await loadPublicDataset({ fetchImpl: hang, timeoutMs: 5 }, real());
    expect(timeout.errorCode).toBe('TIMEOUT');
    expect(timeout.stale).toBe(true);

    const ctrl = new AbortController();
    const p = loadPublicDataset({ fetchImpl: hang, signal: ctrl.signal, timeoutMs: 1000 });
    ctrl.abort();
    await expect(p).rejects.toThrow();
  });
});

describe('describeSync', () => {
  it('never presents a partial query as a full sync', () => {
    const info = describeSync({
      state: 'partial',
      lastAttemptAt: '2026-02-05T12:00:00Z',
      lastPartialSyncAt: '2026-02-05T12:00:00Z',
      lastFullSyncAt: null,
      lastChangeAt: null,
      lastFullReconcileAt: null,
    });
    expect(info.lines.map((l) => l.labelKey)).not.toContain('sync.lastFull');
    expect(info.lines.map((l) => l.labelKey)).toContain('sync.lastPartial');
  });

  it('keeps full, partial and change timestamps distinct', () => {
    const info = describeSync({
      state: 'ok',
      lastAttemptAt: '2026-02-05T12:00:00Z',
      lastPartialSyncAt: '2026-02-04T12:00:00Z',
      lastFullSyncAt: '2026-02-05T12:00:00Z',
      lastChangeAt: '2026-02-03T12:00:00Z',
      lastFullReconcileAt: null,
    });
    expect(info.lines.map((l) => l.labelKey)).toEqual([
      'sync.lastFull',
      'sync.lastPartial',
      'sync.lastChange',
    ]);
  });
});
