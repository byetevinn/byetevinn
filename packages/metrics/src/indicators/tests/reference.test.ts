import { describe, expect, it } from 'vitest';
import { buildDataset, type Coverage } from '../../index.js';
import { ev } from '../../../tests/helpers/testkit.js';

/**
 * Hand-computed reference (issue #17). Three commits in 2025-08, all fully covered:
 *   c1: raw +120 -30, adjusted +100 -20   (lockfile noise removed)
 *   c2: raw +10  -90, adjusted +10  -90   (net negative)
 *   c3: raw +5   -5,  adjusted +0   -0    (everything excluded)
 * raw volume 120+30+10+90+5+5 = 260; adjusted 100+20+10+90 = 220; excluded 40;
 * adjusted added 110, removed 110, modified 220, net growth 0; raw net = 135-125 = +10.
 * These are definitions applied to known inputs, not figures matched to any historical report.
 */
const code = (rawAdded: number, rawRemoved: number, adjAdded: number, adjRemoved: number) => ({
  rawAdded,
  rawRemoved,
  adjAdded,
  adjRemoved,
});
const COVER: Coverage[] = (
  ['official', 'commits', 'prs', 'issues', 'reviews', 'languages'] as const
).map((source) => ({ source, status: 'complete', from: '2025-01-01', to: '2026-03-10' }));
const events = [
  ev('commit.authored', '2025-08-04T15:00:00Z', { code: code(120, 30, 100, 20) }),
  ev('commit.authored', '2025-08-04T16:00:00Z', { code: code(10, 90, 10, 90) }),
  ev('commit.authored', '2025-08-20T15:00:00Z', { code: code(5, 5, 0, 0) }),
];
const month = () => {
  const { dataset } = buildDataset({
    events,
    disclosed: new Set(['s1']),
    coverage: COVER,
    generatedAt: '2026-03-10T15:00:00Z',
    methodologyVersion: 'm1',
    synthetic: true,
    sync: {
      state: 'ok',
      lastAttemptAt: '2026-03-10T14:58:00Z',
      lastPartialSyncAt: null,
      lastFullSyncAt: '2026-03-10T14:58:00Z',
      lastChangeAt: null,
      lastFullReconcileAt: null,
    },
    languages: [],
  });
  const p = dataset.periods.find(
    (x) => x.period.granularity === 'month' && (x.period as { month: string }).month === '2025-08',
  )!;
  return Object.fromEntries(
    Object.entries(p.metrics).map(([k, v]) => [k, (v as { value: number | null }).value]),
  );
};

describe('#17 reference values', () => {
  const m = month();
  it('volumes follow the definitions exactly', () => {
    expect(m['rawVolume']).toBe(260);
    expect(m['adjustedVolume']).toBe(220);
    expect(m['excludedVolume']).toBe(40);
    expect(m['linesAdded']).toBe(110);
    expect(m['linesRemoved']).toBe(110);
    expect(m['linesModified']).toBe(220);
    expect(m['netGrowth']).toBe(0);
  });
  it('invariants: adjusted <= raw, excluded >= 0, finite safe integers, commits counted once', () => {
    expect(m['adjustedVolume']!).toBeLessThanOrEqual(m['rawVolume']!);
    expect(m['excludedVolume']!).toBeGreaterThanOrEqual(0);
    for (const v of Object.values(m)) if (v !== null) expect(Number.isFinite(v)).toBe(true);
    expect(m['commitsObserved']).toBe(3);
  });
  it('a different month and the history stay consistent with the same inputs', () => {
    const { dataset } = buildDataset({
      events,
      disclosed: new Set(['s1']),
      coverage: COVER,
      generatedAt: '2026-03-10T15:00:00Z',
      methodologyVersion: 'm1',
      synthetic: true,
      sync: {
        state: 'never',
        lastAttemptAt: null,
        lastPartialSyncAt: null,
        lastFullSyncAt: null,
        lastChangeAt: null,
        lastFullReconcileAt: null,
      },
      languages: [],
    });
    const h = dataset.periods.find((x) => x.period.granularity === 'history')!;
    expect((h.metrics.adjustedVolume as { value: number }).value).toBe(220);
    const other = dataset.periods.find(
      (x) =>
        x.period.granularity === 'month' && (x.period as { month: string }).month === '2025-09',
    )!;
    expect(other.metrics.rawVolume).toEqual({ status: 'zero', value: 0 });
  });
});
