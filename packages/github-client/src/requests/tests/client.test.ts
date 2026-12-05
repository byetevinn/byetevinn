import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createGithubClient,
  createMemoryEtagStore,
  GithubError,
  paginate,
  type Transport,
  type TransportResponse,
} from '../../index.js';

const ok = (data: unknown, headers: Record<string, string> = {}): TransportResponse => ({
  status: 200,
  headers,
  data,
});
const fail = (status: number, headers: Record<string, string> = {}): TransportResponse => ({
  status,
  headers,
  data: null,
});
const noSleep = { sleep: async () => {}, random: () => 0.5, now: () => 0 };

function scripted(responses: TransportResponse[]): { transport: Transport; calls: number[] } {
  const calls: number[] = [];
  let i = 0;
  const transport: Transport = async () => {
    calls.push(i);
    const r = responses[Math.min(i++, responses.length - 1)];
    if (!r) throw new Error('no response');
    return r;
  };
  return { transport, calls };
}

const schema = z.object({ n: z.number() });

describe('rest', () => {
  it('returns validated data and tracks telemetry', async () => {
    const { transport } = scripted([ok({ n: 1 }, { 'x-ratelimit-remaining': '4999' })]);
    const c = createGithubClient({ transport, env: noSleep });
    const res = await c.rest('/x', undefined, schema);
    expect(res.data.n).toBe(1);
    expect(c.telemetry()).toMatchObject({ requests: 1, rateRemaining: 4999, failures: 0 });
  });

  it('rejects unexpected response shapes', async () => {
    const { transport } = scripted([ok({ n: 'bad' })]);
    const c = createGithubClient({ transport, env: noSleep });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({
      kind: 'invalid-response',
    });
  });

  it('retries 5xx then succeeds', async () => {
    const { transport, calls } = scripted([fail(502), fail(503), ok({ n: 2 })]);
    const c = createGithubClient({ transport, env: noSleep });
    expect((await c.rest('/x', undefined, schema)).data.n).toBe(2);
    expect(calls).toHaveLength(3);
    expect(c.telemetry().retries).toBe(2);
  });

  it('gives up after max attempts', async () => {
    const { transport, calls } = scripted([fail(500)]);
    const c = createGithubClient({ transport, env: noSleep });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({ kind: 'server' });
    expect(calls).toHaveLength(4);
  });

  it.each([
    [401, 'unauthorized'],
    [404, 'not-found'],
    [403, 'forbidden'],
  ])('does not retry HTTP %i (%s)', async (status, kind) => {
    const { transport, calls } = scripted([fail(status)]);
    const c = createGithubClient({ transport, env: noSleep });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({ kind });
    expect(calls).toHaveLength(1);
  });

  it('honours Retry-After on secondary rate limits', async () => {
    const sleeps: number[] = [];
    const { transport } = scripted([fail(403, { 'retry-after': '7' }), ok({ n: 3 })]);
    const c = createGithubClient({
      transport,
      env: { ...noSleep, sleep: async (ms) => void sleeps.push(ms) },
    });
    await c.rest('/x', undefined, schema);
    expect(sleeps[0]).toBeGreaterThanOrEqual(7000);
  });

  it('waits for primary quota reset', async () => {
    const sleeps: number[] = [];
    const { transport } = scripted([
      fail(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '10' }),
      ok({ n: 3 }),
    ]);
    const c = createGithubClient({
      transport,
      env: { ...noSleep, sleep: async (ms) => void sleeps.push(ms) },
    });
    await c.rest('/x', undefined, schema);
    expect(sleeps[0]).toBe(10_000);
  });

  it('uses ETag and serves cache on 304', async () => {
    const seen: Array<string | undefined> = [];
    let n = 0;
    const transport: Transport = async (req) => {
      seen.push(req.headers?.['if-none-match']);
      return n++ === 0 ? ok({ n: 5 }, { etag: '"abc"' }) : fail304();
    };
    const fail304 = (): TransportResponse => ({ status: 304, headers: {}, data: null });
    const c = createGithubClient({ transport, env: noSleep });
    await c.rest('/x', { a: 1 }, schema);
    const second = await c.rest('/x', { a: 1 }, schema);
    expect(seen).toEqual([undefined, '"abc"']);
    expect(second).toMatchObject({ notModified: true, data: { n: 5 } });
    expect(c.telemetry().notModified).toBe(1);
  });

  it('times out and reports sanitized error', async () => {
    const transport: Transport = (req) =>
      new Promise((_, reject) =>
        req.signal?.addEventListener('abort', () => reject(new Error('x'))),
      );
    const c = createGithubClient({
      transport,
      timeoutMs: 10,
      env: noSleep,
      retry: { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 },
    });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('supports cancellation', async () => {
    const transport: Transport = (req) =>
      new Promise((_, reject) =>
        req.signal?.addEventListener('abort', () => reject(new Error('x'))),
      );
    const c = createGithubClient({ transport, env: noSleep });
    const ctl = new AbortController();
    const p = c.rest('/x', undefined, schema, { signal: ctl.signal });
    ctl.abort();
    await expect(p).rejects.toMatchObject({ kind: 'aborted' });
  });

  it('limits concurrency', async () => {
    let active = 0;
    let peak = 0;
    const transport: Transport = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return ok({ n: 1 });
    };
    const c = createGithubClient({ transport, maxConcurrency: 2, env: noSleep });
    await Promise.all(Array.from({ length: 6 }, (_, i) => c.rest(`/x${i}`, undefined, schema)));
    expect(peak).toBe(2);
  });

  it('error messages carry no payloads', async () => {
    const { transport } = scripted([{ status: 401, headers: {}, data: { secret: 'ghp_x' } }]);
    const c = createGithubClient({ transport, env: noSleep });
    const err = await c.rest('/private/x', undefined, schema).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect(String((err as Error).message)).not.toMatch(/ghp_|private/);
  });
});

describe('paginate', () => {
  it('walks all pages until a short page', async () => {
    const pages = [Array(100).fill({ n: 1 }), Array(100).fill({ n: 2 }), [{ n: 3 }]];
    const transport: Transport = async (req) => ok(pages[(req.params?.['page'] as number) - 1]);
    const c = createGithubClient({ transport, env: noSleep });
    const all = await paginate(c, '/x', {}, schema);
    expect(all).toHaveLength(201);
  });
});

describe('graphql', () => {
  const data = z.object({ viewer: z.object({ login: z.string() }) });
  const gql = (body: unknown) => ok(body);

  it('returns validated data and accumulates cost', async () => {
    const { transport } = scripted([
      gql({ data: { viewer: { login: 'a' }, rateLimit: { cost: 2 } } }),
    ]);
    const c = createGithubClient({ transport, env: noSleep });
    expect((await c.graphql('q', {}, data)).viewer.login).toBe('a');
    expect(c.telemetry().graphqlCost).toBe(2);
  });

  it('fails on partial errors unless explicitly allowed', async () => {
    const body = gql({ data: { viewer: { login: 'a' } }, errors: [{ type: 'FORBIDDEN' }] });
    const c = createGithubClient({ transport: scripted([body]).transport, env: noSleep });
    await expect(c.graphql('q', {}, data)).rejects.toMatchObject({ kind: 'partial' });
    const ok2 = await c.graphql('q', {}, data, { allowPartial: true });
    expect(ok2.viewer.login).toBe('a');
  });

  it('retries GraphQL RATE_LIMITED errors', async () => {
    const { transport, calls } = scripted([
      gql({ data: null, errors: [{ type: 'RATE_LIMITED' }] }),
      gql({ data: { viewer: { login: 'b' } } }),
    ]);
    const c = createGithubClient({ transport, env: noSleep });
    expect((await c.graphql('q', {}, data)).viewer.login).toBe('b');
    expect(calls).toHaveLength(2);
  });
});

describe('error surfaces (F02)', () => {
  it('schema failures never echo response values', async () => {
    const secret = 'ghp_' + 'z'.repeat(36);
    const { transport } = scripted([ok({ n: secret })]);
    const c = createGithubClient({ transport, env: noSleep });
    const err = await c.rest('/x', undefined, schema).catch((e: unknown) => e);
    expect(String((err as Error).message)).not.toContain(secret);
    expect(JSON.stringify(err)).not.toContain(secret);
  });

  it('invalid cached data on 304 is a sanitized error, not a ZodError', async () => {
    let n = 0;
    const transport: Transport = async () =>
      n++ === 0 ? ok({ n: 1 }, { etag: '"e"' }) : { status: 304, headers: {}, data: null };
    const c = createGithubClient({ transport, env: noSleep });
    await c.rest('/x', undefined, schema);
    await expect(c.rest('/x', undefined, z.object({ n: z.string() }))).rejects.toMatchObject({
      kind: 'invalid-response',
    });
  });

  it('tracks per-resource telemetry, bytes, and distinguishes 403 secondary rate limit from permission forbidden', async () => {
    const { transport } = scripted([
      {
        status: 200,
        headers: {
          'x-ratelimit-resource': 'search',
          'x-ratelimit-limit': '30',
          'x-ratelimit-remaining': '29',
          'x-ratelimit-reset': '1800000000',
        },
        data: { n: 7 },
      },
      {
        status: 403,
        headers: { 'x-ratelimit-resource': 'search', 'x-ratelimit-remaining': '19' },
        data: { message: 'You have exceeded a secondary rate limit.' },
      },
      {
        status: 200,
        headers: { 'x-ratelimit-resource': 'search', 'x-ratelimit-remaining': '18' },
        data: { n: 8 },
      },
      {
        status: 403,
        headers: { 'x-ratelimit-resource': 'core' },
        data: { message: 'Resource not accessible by integration' },
      },
    ]);
    const c = createGithubClient({ transport, env: noSleep });
    await c.rest('/search/commits', undefined, schema);
    const second = await c.rest('/search/issues', undefined, schema);
    expect(second.data.n).toBe(8);
    await expect(c.rest('/repos/a/b', undefined, schema)).rejects.toMatchObject({
      kind: 'forbidden',
    });
    const t = c.telemetry();
    expect(t.bytes).toBeGreaterThan(0);
    expect(t.byResource.search).toMatchObject({
      requests: 3,
      retries: 1,
      limit: 30,
      remaining: 18,
      resetEpochSec: 1800000000,
    });
    expect(t.byResource.core).toMatchObject({ requests: 1, retries: 0, failures: 1 });
  });

  it('evicts oldest entry in bounded ETag store by count, bytes, and TTL', () => {
    let nowMs = 1_000;
    const store = createMemoryEtagStore([], {
      maxEntries: 5,
      maxTotalBytes: 160,
      maxEntryBytes: 100,
      ttlMs: 1_000,
      now: () => nowMs,
    });
    store.set('a', { etag: '"1"', data: 'x'.repeat(20) });
    store.set('b', { etag: '"2"', data: 'y'.repeat(20) });
    store.set('c', { etag: '"3"', data: 'z'.repeat(20) });
    expect(store.get('a')).toBeUndefined();
    expect(store.entries?.().map(([k]) => k)).toEqual(['b', 'c']);
    // Oversized single entry is rejected without evicting valid entries
    store.set('huge', { etag: '"4"', data: 'w'.repeat(200) });
    expect(store.get('huge')).toBeUndefined();
    expect(store.entries?.().map(([k]) => k)).toEqual(['b', 'c']);
    // Expired entries are evicted on read/entries
    nowMs += 1_000;
    expect(store.get('b')).toBeUndefined();
    expect(store.entries?.()).toEqual([]);
  });

  it('persists minimized parsed.data in ETag store and evicts corrupt 304 cache fail-closed', async () => {
    const store = createMemoryEtagStore();
    const { transport } = scripted([
      { status: 200, headers: { etag: '"e1"' }, data: { n: 1, secretRawField: 'drop-me' } },
      { status: 304, headers: { etag: '"e1"' }, data: null },
    ]);
    const c = createGithubClient({ transport, etagStore: store, env: noSleep });
    const first = await c.rest('/min', undefined, schema);
    expect(first.data).toEqual({ n: 1 });
    const stored = store.entries?.()[0]?.[1];
    expect(stored?.data).toEqual({ n: 1 });
    // Corrupt/incompatible schema on 304 fails closed and clears the stale entry
    await expect(c.rest('/min', undefined, z.object({ n: z.string() }))).rejects.toMatchObject({
      kind: 'invalid-response',
    });
    expect(store.entries?.()).toEqual([]);
  });
});
