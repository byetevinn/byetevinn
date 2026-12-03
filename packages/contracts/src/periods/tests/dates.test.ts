import { describe, expect, it } from 'vitest';
import { localDate } from '../dates.js';

describe('localDate uses the real America/Sao_Paulo rules', () => {
  it('current offset (-03:00) and midnight boundaries', () => {
    expect(localDate('2026-01-01T02:59:59Z')).toBe('2025-12-31');
    expect(localDate('2026-01-01T03:00:00Z')).toBe('2026-01-01');
    expect(localDate('2026-12-31T23:59:59Z')).toBe('2026-12-31');
  });
  it('leap day and month/year turns', () => {
    expect(localDate('2024-03-01T02:59:59Z')).toBe('2024-02-29');
    expect(localDate('2024-03-01T03:00:00Z')).toBe('2024-03-01');
    expect(localDate('2025-03-01T02:59:59Z')).toBe('2025-02-28');
    expect(localDate('2018-12-31T23:30:00Z')).toBe('2018-12-31');
  });
  it('daylight saving time before 2019 (-02:00): a fixed -03:00 would be wrong', () => {
    expect(localDate('2018-12-15T02:00:00Z')).toBe('2018-12-15'); // fixed -03:00 would say 12-14
    expect(localDate('2018-12-15T01:59:59Z')).toBe('2018-12-14');
    expect(localDate('2018-01-01T02:00:00Z')).toBe('2018-01-01'); // DST in January
  });
  it('transition days: start (2018-11-04) and end (2019-02-17), including the repeated hour', () => {
    expect(localDate('2018-11-04T02:59:59Z')).toBe('2018-11-03');
    expect(localDate('2018-11-04T03:00:00Z')).toBe('2018-11-04');
    expect(localDate('2019-02-17T01:59:59Z')).toBe('2019-02-16'); // still -02:00
    expect(localDate('2019-02-17T02:30:00Z')).toBe('2019-02-16'); // repeated 23:xx at -03:00
    expect(localDate('2019-02-17T03:00:00Z')).toBe('2019-02-17');
  });
  it('rejects invalid timestamps and is deterministic', () => {
    expect(() => localDate('not a date')).toThrow(RangeError);
    expect(localDate('2020-06-15T12:00:00Z')).toBe(localDate('2020-06-15T12:00:00Z'));
  });
});
