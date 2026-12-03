import { describe, expect, it } from 'vitest';
import { PublicDatasetSchema } from '../../index.js';
import { syntheticFixtures } from '../index.js';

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
});
