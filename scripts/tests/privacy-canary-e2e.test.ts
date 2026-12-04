import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { main } from '../../apps/collector/src/cli/cli.js';
import { commit, detail, fakeGithub } from '../../apps/collector/tests/helpers/fake-github.js';
import { parsePublishArgs, runPublish } from '../publish/publish.js';
import { KEY, NOW, pinOf, publicRepo, root } from './helpers/live-harness.js';

vi.setConfig({ testTimeout: 30_000 });
afterAll(() => rmSync(root, { recursive: true, force: true }));

// built at runtime so the repository scanner never sees a token-shaped literal
const TOKEN = 'ghp' + '_CANARYTOKEN0123456789abcdefghijklmnopqrs';
/** Strings that must NEVER reach any public artifact, log or report. */
const CANARIES = [
  'acme/internal-billing-repo',
  'internal-billing-repo',
  'CANARY-SECRET-MESSAGE',
  'canary-private-file.ts',
  'canary.person@private.example',
  TOKEN,
  KEY,
];

function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    if (n === '.git') continue;
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

describe('privacy canaries across every published format and every log', () => {
  it('private sources are collected but never appear in dataset, SVG, status, manifest, logs or reports', async () => {
    const state = mkdtempSync(join(root, 'canary-state-'));
    writeFileSync(
      join(state, 'authorization.json'),
      JSON.stringify({
        login: 'me',
        emails: ['canary.person@private.example'],
        authorized: true,
        collect: ['repo:1', 'repo:2'],
        disclose: ['repo:1'],
        baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
      }),
    );
    const w = {
      calls: [] as string[],
      repos: [
        {
          id: 1,
          full: 'me/pub',
          languages: { TypeScript: 100 },
          commits: [commit('a1', { date: '2026-03-04T15:00:00Z' })],
          details: { a1: detail([['src/a.ts', 10, 1]]) },
        },
        {
          id: 2,
          full: 'acme/internal-billing-repo',
          private: true,
          languages: { Cobol: 999 },
          commits: [
            commit('b1', {
              date: '2026-03-06T15:00:00Z',
              message: 'CANARY-SECRET-MESSAGE',
              email: 'canary.person@private.example',
            }),
          ],
          details: { b1: detail([['canary-private-file.ts', 99, 0]]) },
        },
      ],
    };
    const logs: string[] = [];
    const sink = (...a: unknown[]) => void logs.push(a.map(String).join(' '));
    vi.spyOn(console, 'log').mockImplementation(sink);
    vi.spyOn(console, 'error').mockImplementation(sink);
    const code = await main(
      ['sync', '--state-dir', state, '--bootstrap', '--json'],
      { GITHUB_TOKEN: TOKEN, BYETEVINN_SEAL_KEY: KEY, BYETEVINN_STATE_SERIALIZED: '1' },
      { transport: fakeGithub(w), now: () => NOW },
    );
    expect([0, 2]).toContain(code);
    const repo = publicRepo();
    const r = await runPublish(parsePublishArgs(['run', '--state', state, '--repo', repo]), {
      BYETEVINN_SEAL_KEY: KEY,
      BYETEVINN_PUBLISH_ENABLED: '1',
      BYETEVINN_STATE_SERIALIZED: '1',
      BYETEVINN_PUBLIC_REPO: pinOf(repo),
    });
    logs.push(r.message);
    expect(r.message).toMatch(/^published/);

    const published = walk(repo);
    expect(published.some((p) => p.endsWith('.svg'))).toBe(true);
    expect(published.some((p) => p.endsWith('status.json'))).toBe(true);
    for (const p of published)
      for (const c of CANARIES) expect(readFileSync(p, 'utf8'), `${p} leaks ${c}`).not.toContain(c);
    for (const l of logs) for (const c of CANARIES) expect(l).not.toContain(c);
    // the private source was really collected (the canary is meaningful), only never disclosed
    expect(w.calls.some((c) => c.includes('internal-billing-repo'))).toBe(true);
  });
});
