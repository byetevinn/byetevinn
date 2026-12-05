import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import type { Transport, TransportRequest, TransportResponse } from '@byetevinn/github-client';
import { buildLiveConfig } from '../runtime.js';
import { skipIdleSyncCommits } from '../runtime-cache.js';
import { runPipeline } from '../../../pipeline/pipeline.js';
import { createBudget, type Collector } from '../../types.js';

const NOW = Date.parse('2026-03-20T12:00:00Z');

const authJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    login: 'me',
    emails: ['me@example.com'],
    excludedLogins: [],
    authorized: true,
    collect: ['repo:1'],
    disclose: ['repo:1'],
    baselines: { 'repo:1': { private: false, ownerLogin: 'me' } },
    purpose: 'local-only',
    ...over,
  });

function recordingTransport(): {
  transport: Transport;
  calls: TransportRequest[];
} {
  const calls: TransportRequest[] = [];
  const langEtag = '"lang-v1"';
  const langBody: Record<string, number> = { TypeScript: 100 };
  const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
    calls.push(req);
    if (req.url === '/user/repos') {
      return {
        status: 200,
        headers: {},
        data: [
          {
            id: 1,
            full_name: 'me/one',
            owner: { type: 'User', login: 'me' },
            private: false,
            archived: false,
            disabled: false,
            fork: false,
            permissions: { admin: true, push: true, pull: true },
            pushed_at: '2026-03-01T00:00:00Z',
          },
        ],
      };
    }
    if (req.url.endsWith('/languages')) {
      const inm = req.headers?.['If-None-Match'] ?? req.headers?.['if-none-match'];
      if (inm === langEtag) {
        return { status: 304, headers: { etag: langEtag }, data: null };
      }
      return { status: 200, headers: { etag: langEtag }, data: langBody };
    }
    if (req.url === '/graphql') {
      const q = String((req.params as { query?: string } | undefined)?.query ?? '');
      if (q.includes('pullRequests'))
        return {
          status: 200,
          headers: {},
          data: {
            data: {
              repository: {
                pullRequests: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
              },
            },
          },
        };
      return {
        status: 200,
        headers: {},
        data: {
          data: {
            repository: {
              issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
            },
          },
        },
      };
    }
    return { status: 200, headers: {}, data: [] };
  };
  return { transport, calls };
}

describe('runtime adaptive caches and telemetry', () => {
  it('caches inventory for 6h with affiliation=owner, invalidates on auth change, and persists ETags for 304', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authJson());
    const rec = recordingTransport();

    // 1st run: discovers inventory (1 REST call with affiliation=owner), stores inventory/cache.json & cache/etags.json
    const cfg1 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    expect(cfg1.blocked).toBeUndefined();
    expect(cfg1.config).not.toBeNull();
    const invCall1 = rec.calls.find((c) => c.url.includes('/user/repos'));
    expect(invCall1?.params?.['affiliation']).toBe('owner');
    const r1 = await runPipeline({ ...cfg1.config!, bootstrap: true, initialDays: 10 });
    expect(r1.exitCode).toBe(0);
    expect(r1.telemetry?.requests).toBeGreaterThan(0);
    expect(r1.telemetry?.byResource?.core).toBeDefined();
    expect(fs.files.has('inventory/cache.json')).toBe(true);
    expect(fs.files.has('cache/etags.json')).toBe(true);

    // 2nd run within 6h: skips /user/repos completely AND skips idle repo commits (pushed_at 2026-03-01 < window.from)
    rec.calls.length = 0;
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    expect(rec.calls.some((c) => c.url.includes('/user/repos'))).toBe(false);
    const r2 = await runPipeline({ ...cfg2.config!, initialDays: 10 });
    expect(r2.exitCode).toBe(0);
    expect(rec.calls.some((c) => c.url.includes('/commits'))).toBe(false);

    // 3rd run after 6h+1ms: inventory cache expires, AND languages uses persisted ETag -> 304 Not Modified!
    rec.calls.length = 0;
    const cfg3 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 6 * 3_600_000 + 1_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    expect(rec.calls.some((c) => c.url.includes('/user/repos'))).toBe(true);
    const r3 = await runPipeline({ ...cfg3.config!, initialDays: 10 });
    expect(r3.telemetry?.notModified).toBeGreaterThanOrEqual(1);

    // Auth change immediately invalidates inventory cache even within TTL
    rec.calls.length = 0;
    fs.files.set('authorization.json', authJson({ excludedLogins: ['bot'] }));
    await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 6 * 3_600_000 + 2_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    expect(rec.calls.some((c) => c.url.includes('/user/repos'))).toBe(true);
  });

  it('skipIdleSyncCommits skips only when cursor is null and pushedAt + 5m < window.from', async () => {
    let innerCalls = 0;
    const inner: Collector = {
      name: 'github-commits',
      kind: 'commits',
      kinds: ['commit.authored'],
      async collect() {
        innerCalls++;
        return { events: [], remove: [], cursor: null, gaps: [] };
      },
    };
    const wrapped = skipIdleSyncCommits(inner, () => '2026-03-10T00:00:00Z');
    const dummyBudget = createBudget(10);
    // Older than window.from - 5m -> skipped
    const skipped = await wrapped.collect({
      sourceId: 'repo:1',
      window: { from: '2026-03-19T00:00:00Z', to: '2026-03-20T00:00:00Z' },
      cursor: null,
      budget: dummyBudget,
    });
    expect(innerCalls).toBe(0);
    expect(skipped.cursor).toBeNull();

    // Resumed cursor -> never skipped
    await wrapped.collect({
      sourceId: 'repo:1',
      window: { from: '2026-03-19T00:00:00Z', to: '2026-03-20T00:00:00Z' },
      cursor: '0:2',
      budget: dummyBudget,
    });
    expect(innerCalls).toBe(1);
  });
});
