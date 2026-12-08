import { describe, expect, it } from 'vitest';
import { formatAppVersion, getAppBuildSha, getAppVersion } from '../app-version.js';

describe('app-version', () => {
  it('returns a valid SemVer fallback when Vite define is absent', () => {
    expect(getAppVersion()).toMatch(/^\d+\.\d+\.\d+/);
    expect(typeof getAppBuildSha()).toBe('string');
    expect(formatAppVersion('0.7.1', '')).toBe('v0.7.1');
    expect(formatAppVersion('0.7.1', 'abcdef1')).toBe('v0.7.1 · abcdef1');
  });
});
