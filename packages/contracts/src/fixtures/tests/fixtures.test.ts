import { describe, expect, it } from 'vitest';
import { ARITHMETIC, PublicDatasetSchema } from '../../index.js';
import { syntheticFixtures, visualPreviewDataset } from '../index.js';

describe('synthetic fixtures', () => {
  const fixtures = syntheticFixtures();
  it('are valid, deterministic and explicitly synthetic', () => {
    expect(Object.keys(fixtures).sort()).toEqual(
      [
        'calendarPartial',
        'dailyAuthorized',
        'dailySuppressed',
        'dailyUnavailable',
        'empty',
        'extreme',
        'failure',
        'full',
        'languages',
        'negative',
        'openPeriod',
        'partial',
        'suppressed',
        'ties',
      ].sort(),
    );
    for (const [name, d] of Object.entries(fixtures)) {
      const r = PublicDatasetSchema.safeParse(d);
      expect(r.success, name).toBe(true);
      expect(d.synthetic, name).toBe(true);
    }
    expect(syntheticFixtures()).toEqual(fixtures);
  });
  it('cover the required scenarios', () => {
    expect(fixtures['empty']!.periods).toEqual([]);
    expect(fixtures['ties']!.records[0]!.tieCount).toBe(3);
    expect(fixtures['negative']!.records[0]!.value).toBeLessThan(0);
    expect(fixtures['failure']!.sync.state).toBe('failed');
    expect(fixtures['openPeriod']!.periods.some((p) => p.state === 'partial')).toBe(true);
  });

  it('visualPreviewDataset is valid, deterministic, rich and respects arithmetic invariants', () => {
    const v = visualPreviewDataset();
    expect(PublicDatasetSchema.safeParse(v).success).toBe(true);
    expect(v.synthetic).toBe(true);
    expect(visualPreviewDataset()).toEqual(v);
    expect(v.coverage.length).toBe(6);
    expect(v.periods.filter((p) => p.period.granularity === 'year').length).toBeGreaterThanOrEqual(
      3,
    );
    expect(v.periods.filter((p) => p.period.granularity === 'month').length).toBeGreaterThanOrEqual(
      24,
    );
    expect(v.periods.filter((p) => p.period.granularity === 'day').length).toBeGreaterThanOrEqual(
      90,
    );
    expect(v.periods.some((p) => p.period.granularity === 'rolling' && p.period.days === 30)).toBe(
      true,
    );
    expect(v.periods.some((p) => p.period.granularity === 'rolling' && p.period.days === 365)).toBe(
      true,
    );
    expect(v.languages.some((l) => l.basis === 'repository-bytes')).toBe(true);
    expect(v.languages.some((l) => l.basis === 'observed-changes')).toBe(true);
    for (const p of v.periods) {
      for (const rel of ARITHMETIC) {
        const a = p.metrics[rel.a]?.value;
        const b = p.metrics[rel.b]?.value;
        const r = p.metrics[rel.result]?.value;
        if (typeof a === 'number' && typeof b === 'number' && typeof r === 'number') {
          expect(r).toBe(rel.op === 'sum' ? a + b : a - b);
        }
      }
    }
  });
});
