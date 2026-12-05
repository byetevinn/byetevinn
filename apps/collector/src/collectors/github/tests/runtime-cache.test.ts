import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import type { Transport, TransportRequest, TransportResponse } from '@byetevinn/github-client';
import { buildLiveConfig } from '../runtime.js';
import {
  ETAG_CACHE_SCHEMA_VERSION,
  isPersistableEtagKey,
  skipIdleSyncCommits,
} from '../runtime-cache.js';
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

function recordingTransport(opts: { pushedAt?: string } = {}): {
  transport: Transport;
  calls: TransportRequest[];
  setPushedAt: (iso: string) => void;
} {
  const calls: TransportRequest[] = [];
  let pushedAt = opts.pushedAt ?? '2026-03-01T00:00:00Z';
  let repoVersion = 1;
  const langEtag = '"lang-v1"';
  const langBody: Record<string, number> = { TypeScript: 100 };
  const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
    calls.push(req);
    if (req.url === '/user/repos') {
      const etag = `"repos-v${repoVersion}"`;
      const inm = req.headers?.['If-None-Match'] ?? req.headers?.['if-none-match'];
      if (inm === etag) {
        return { status: 304, headers: { etag }, data: null };
      }
      return {
        status: 200,
        headers: { etag },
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
            pushed_at: pushedAt,
            description: 'raw-field-should-not-persist',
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
    if (req.url.endsWith('/commits')) {
      return {
        status: 200,
        headers: { etag: '"commits-v1"' },
        data: [],
      };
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
  return {
    transport,
    calls,
    setPushedAt(iso: string) {
      pushedAt = iso;
      repoVersion++;
    },
  };
}

describe('runtime adaptive caches and telemetry', () => {
  it('revalidates /user/repos via ETag 304, persists only minimized safe endpoints, and detects new pushes immediately', async () => {
    const fs = createMemoryFs();
    fs.files.set('authorization.json', authJson());
    const rec = recordingTransport();

    // 1st run: discovers inventory, writes minimized cache/etags.json & inventory/latest.json under lock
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
    // Before runPipeline acquires the lock, neither inventory/latest.json nor cache/etags.json is written
    expect(fs.files.has('inventory/latest.json')).toBe(false);
    expect(fs.files.has('cache/etags.json')).toBe(false);

    const r1 = await runPipeline({ ...cfg1.config!, bootstrap: true, initialDays: 10 });
    expect(r1.exitCode).toBe(0);
    expect(r1.telemetry?.requests).toBeGreaterThan(0);
    expect(fs.files.has('inventory/latest.json')).toBe(true);
    expect(fs.files.has('cache/etags.json')).toBe(true);

    const etagPayload = JSON.parse(fs.files.get('cache/etags.json') ?? '{}') as {
      schemaVersion: number;
      purpose: string;
      entries: Array<[string, { data: unknown }]>;
    };
    expect(etagPayload.schemaVersion).toBe(ETAG_CACHE_SCHEMA_VERSION);
    expect(etagPayload.purpose).toBe('local-only');
    expect(etagPayload.entries.every(([k]) => isPersistableEtagKey(k))).toBe(true);
    // Raw unvalidated fields like `description` were stripped
    expect(fs.files.get('cache/etags.json')).not.toContain('raw-field-should-not-persist');

    // 2nd run: revalidates /user/repos and /languages via ETag -> 304 Not Modified; skips idle commits
    rec.calls.length = 0;
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    expect(rec.calls.some((c) => c.url.includes('/user/repos'))).toBe(true);
    const r2 = await runPipeline({ ...cfg2.config!, initialDays: 10 });
    expect(r2.exitCode).toBe(0);
    expect(r2.telemetry?.notModified).toBe(1);
    expect(rec.calls.some((c) => c.url.includes('/commits'))).toBe(false);

    // 3rd run after a new push within 2 minutes: ETag misses -> fresh pushed_at -> commits are NOT skipped!
    rec.calls.length = 0;
    rec.setPushedAt('2026-03-20T12:01:30Z');
    const cfg3 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 120_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    const r3 = await runPipeline({ ...cfg3.config!, initialDays: 10 });
    expect(r3.exitCode).toBe(0);
    expect(rec.calls.some((c) => c.url.includes('/commits'))).toBe(true);
    // /commits ETag must never be persisted to cache/etags.json
    const afterCommits = JSON.parse(fs.files.get('cache/etags.json') ?? '{}') as {
      entries: Array<[string, unknown]>;
    };
    expect(afterCommits.entries.some(([k]) => k.includes('/commits'))).toBe(false);

    // Auth change immediately invalidates persisted ETag cache
    rec.calls.length = 0;
    fs.files.set('authorization.json', authJson({ excludedLogins: ['bot'] }));
    await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 180_000,
      transport: rec.transport,
      base: { mode: 'sync', owner: 'test', methodologyVersion: 'm1', budget: 50, dryRun: false },
    });
    const invReq = rec.calls.find((c) => c.url.includes('/user/repos'));
    expect(invReq?.headers?.['if-none-match']).toBeUndefined();
  });

  it('filters persistable ETag keys to /user/repos and /repos/:owner/:repo/languages only', () => {
    expect(isPersistableEtagKey('/user/repos?[["affiliation","owner"]]')).toBe(true);
    expect(isPersistableEtagKey('/repos/a/b/languages?[]')).toBe(true);
    expect(isPersistableEtagKey('/repos/a/b/commits?[]')).toBe(false);
    expect(isPersistableEtagKey('/repos/a/b/commits/123?[]')).toBe(false);
    expect(isPersistableEtagKey('/search/commits?[]')).toBe(false);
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
