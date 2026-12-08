import { describe, expect, it } from 'vitest';
import { getAppBuildSha, getAppVersion } from '../app-version.js';

describe('app-version', () => {
  it('returns a valid SemVer fallback when Vite define is absent', () => {
    expect(getAppVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof getAppBuildSha()).toBe('string');
  });
});
