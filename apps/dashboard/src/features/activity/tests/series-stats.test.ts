import { describe, expect, it } from 'vitest';
import type { SeriesPoint } from '../../../shared/data/metrics-helpers.js';
import { seriesStats } from '../series-stats.js';

const pt = (label: string, value: number | null, over: Partial<SeriesPoint> = {}): SeriesPoint => ({
  key: label,
  label,
  value,
  state: 'complete',
  metricStatus: value === 0 ? 'zero' : 'observed',
  ...over,
});

describe('seriesStats', () => {
  it('totals, averages and highlights only complete observed periods; ties keep every label', () => {
    const s = seriesStats('prsCreated', [pt('2026-01', 4), pt('2026-02', 0), pt('2026-03', 4)]);
    expect(s).toMatchObject({ counted: 3, excluded: 0, total: 8, additive: true });
    expect(s.average).toBeCloseTo(8 / 3);
    expect(s.highlight).toEqual({ labels: ['2026-01', '2026-03'], value: 4 });
  });

  it('never counts partial, unavailable or suppressed periods (not even as zero)', () => {
    const s = seriesStats('commitsObserved', [
      pt('a', 10),
      pt('b', 99, { state: 'partial' }),
      pt('c', null, { metricStatus: 'unavailable' }),
      pt('d', 50, { metricStatus: 'suppressed' }),
    ]);
    expect(s).toMatchObject({ counted: 1, excluded: 3, total: 10, average: 10 });
    expect(s.highlight).toEqual({ labels: ['a'], value: 10 });
  });

  it('does not sum non-additive metrics and reports nothing for an empty selection', () => {
    const s = seriesStats('mergeRate' as never, [pt('a', 0.5), pt('b', 0.7)]);
    expect(s).toMatchObject({ additive: false, total: null, average: null });
    expect(seriesStats('prsCreated', [])).toMatchObject({
      total: null,
      highlight: null,
      counted: 0,
    });
  });
});
