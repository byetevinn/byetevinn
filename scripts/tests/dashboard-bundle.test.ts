import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkDashboardBundle } from '../checks/verify-build.js';

const root = mkdtempSync(join(tmpdir(), 'dash-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function dist(files: Record<string, string>): string {
  const dir = join(root, Math.random().toString(36).slice(2));
  mkdirSync(join(dir, 'assets'), { recursive: true });
  for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c);
  return dir;
}
const html = (ref: string) =>
  `<html><script type="module" src="${ref}"></script><link rel="stylesheet" href="/byetevinn/assets/a.css"></html>`;

describe('checkDashboardBundle', () => {
  it('accepts assets under the Pages base path and a clean bundle', () => {
    const d = dist({
      'index.html': html('/byetevinn/assets/a.js'),
      'assets/a.js': 'console.log(1)',
    });
    expect(checkDashboardBundle(d, '/byetevinn/')).toEqual([]);
  });

  it('flags assets outside the base path and external assets', () => {
    expect(
      checkDashboardBundle(dist({ 'index.html': html('/assets/a.js') }), '/byetevinn/').join(),
    ).toMatch(/outside base path/);
    expect(
      checkDashboardBundle(
        dist({ 'index.html': html('https://cdn.example.test/a.js') }),
        '/byetevinn/',
      ).join(),
    ).toMatch(/external asset/);
  });

  it.each([
    ['token', 'x="ghp_' + 'a'.repeat(36) + '"'],
    ['seal key name', 'process.env.BYETEVINN_SEAL_KEY'],
    ['HMAC sealing module', '"byetevinn.approved.v1:"'],
    ['state marker', '".private-state"'],
    ['fixture canary', '"2026-02-05T12:00:00Z"'],
  ])('flags %s in the bundle', (_n, body) => {
    const d = dist({ 'index.html': html('/byetevinn/assets/a.js'), 'assets/a.js': body });
    expect(checkDashboardBundle(d, '/byetevinn/').join()).toMatch(/found in assets\/a\.js/);
  });
});
