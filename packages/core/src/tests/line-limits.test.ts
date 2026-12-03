import { describe, expect, it } from 'vitest';
import { LINE_LIMITS, limitFor } from '../line-limits.js';

describe('limitFor', () => {
  it('uses the test limit for test files', () => {
    expect(limitFor('a/b.test.ts')).toBe(LINE_LIMITS.test);
  });
  it('uses the code limit otherwise', () => {
    expect(limitFor('a/b.ts')).toBe(LINE_LIMITS.code);
  });
});
