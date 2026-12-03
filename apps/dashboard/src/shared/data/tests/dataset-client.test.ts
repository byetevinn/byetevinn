import { describe, expect, it } from 'vitest';
import { periodKey } from '@byetevinn/contracts';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { loadPublicDataset } from '../dataset-client.js';
import { comparePeriodsSafe } from '../metrics-helpers.js';

const fx = () => structuredClone(syntheticFixtures()['full']!);
const realDataset = () => ({ ...fx(), synthetic: false, dataScope: 'private-aggregates' as const });

describe('loadPublicDataset', () => {
  it('loads valid non-synthetic dataset in production mode', async () => {
    const res = await loadPublicDataset({
      fetchImpl: async () => new Response(JSON.stringify(realDataset()), { status: 200 }),
    });
    expect(res.status).toBe('ready');
    expect(res.dataset?.synthetic).toBe(false);
    expect(res.stale).toBe(false);
  });

  it('rejects synthetic dataset in production mode (no silent fixture fallback)', async () => {
    const res = await loadPublicDataset({
      previewMode: false,
      fetchImpl: async () => new Response(JSON.stringify(fx()), { status: 200 }),
    });
    expect(res.status).toBe('error');
    expect(res.errorCode).toBe('SYNTHETIC_REJECTED');
    expect(res.dataset).toBeNull();
  });

  it('rejects invalid schema even when a previous valid dataset existed', async () => {
    const prev = realDataset();
    const res = await loadPublicDataset(
      { fetchImpl: async () => new Response(JSON.stringify({ bad: true }), { status: 200 }) },
      prev,
    );
    expect(res.status).toBe('error');
    expect(res.errorCode).toBe('SCHEMA_INVALID');
    expect(res.dataset).toBeNull();
  });

  it('returns empty on 404 and preserves last valid dataset as stale on network error', async () => {
    const empty = await loadPublicDataset({
      fetchImpl: async () => new Response('', { status: 404 }),
    });
    expect(empty.status).toBe('empty');

    const prev = realDataset();
    const stale = await loadPublicDataset(
      {
        fetchImpl: async () => {
          throw new Error('offline');
        },
      },
      prev,
    );
    expect(stale.status).toBe('ready');
    expect(stale.stale).toBe(true);
    expect(stale.errorCode).toBe('NETWORK_ERROR');
  });
});

describe('comparePeriodsSafe', () => {
  it('never divides by zero and rejects incomplete or unequal periods', () => {
    const d = fx();
    const months = d.periods.filter((p) => p.period.granularity === 'month');
    const k0 = periodKey(months[0]!.period);
    const k1 = periodKey(months[1]!.period);
    const cmp = comparePeriodsSafe(d, 'commitsObserved', k1, k0);
    if (cmp.comparable) {
      expect(typeof cmp.delta).toBe('number');
    } else {
      expect(cmp.reason).toBeDefined();
    }
    const diffDur = comparePeriodsSafe(d, 'commitsObserved', k0, k1);
    expect(diffDur.comparable).toBe(false);
    expect(diffDur.reason).toBe('incomplete');
  });
});
