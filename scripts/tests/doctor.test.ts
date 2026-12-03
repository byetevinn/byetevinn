import { describe, expect, it } from 'vitest';
import { checkNode, checkToken } from '../diagnostics/doctor.js';

describe('doctor', () => {
  it('validates node versions', () => {
    expect(checkNode('v22.16.0').ok).toBe(true);
    expect(checkNode('v24.1.0').ok).toBe(true);
    expect(checkNode('v22.15.9').ok).toBe(false);
    expect(checkNode('v20.0.0').ok).toBe(false);
  });

  it('never leaks the token value', () => {
    const c = checkToken({ GITHUB_TOKEN: 'ghp_' + 'x'.repeat(36) });
    expect(c.detail).not.toContain('ghp_');
    expect(c.detail).toContain('set');
    expect(checkToken({}).detail).toContain('public mode');
  });
});
