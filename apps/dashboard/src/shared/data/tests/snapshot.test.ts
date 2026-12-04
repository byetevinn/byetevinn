import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { loadPublicDataset } from '../dataset-client.js';
import { nextPollDelay, POLL_BASE_MS, POLL_MAX_MS } from '../polling.js';
import { sha256Text, verifySnapshot } from '../snapshot-verify.js';

const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});

async function published(d = real()) {
  const text = JSON.stringify(d) + '\n';
  const sha = await sha256Text(text);
  const manifest = {
    schemaVersion: '1.0.0',
    snapshotSha256: sha,
    files: { 'data/approved.json': { sha256: sha, bytes: text.length } },
  };
  const status = { schemaVersion: '1.0.0', snapshotSha256: sha, invalidated: false };
  return { text, sha, manifest, status };
}

function server(routes: Record<string, () => Response>): typeof fetch {
  return async (input) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.startsWith(k));
    return key ? routes[key]!() : new Response('', { status: 404 });
  };
}
const json =
  (v: unknown, status = 200) =>
  () =>
    new Response(JSON.stringify(v), { status });
const raw = (t: string) => () => new Response(t, { status: 200 });
const urls = {
  url: 'https://data.test/data/approved.json',
  manifestUrl: 'https://data.test/data/manifest.json',
  statusUrl: 'https://data.test/data/status.json',
};

describe('snapshot verification', () => {
  it('accepts matching dataset, manifest and status', async () => {
    const p = await published();
    expect(await verifySnapshot(p.text, p.manifest, p.status)).toEqual({ ok: true });
  });

  it('rejects mixed snapshots, bad manifests and mismatching status', async () => {
    const p = await published();
    expect((await verifySnapshot(p.text + ' ', p.manifest, p.status)).ok).toBe(false);
    expect(await verifySnapshot(p.text, { nope: 1 }, p.status)).toEqual({
      ok: false,
      code: 'MANIFEST_INVALID',
    });
    expect(
      await verifySnapshot(p.text, p.manifest, { ...p.status, snapshotSha256: 'a'.repeat(64) }),
    ).toEqual({ ok: false, code: 'STATUS_MISMATCH' });
  });
});

describe('loadPublicDataset with manifest (static hosting, separate origin)', () => {
  it('loads a consistent snapshot from another origin', async () => {
    const p = await published();
    const res = await loadPublicDataset({
      ...urls,
      fetchImpl: server({
        [urls.manifestUrl]: json(p.manifest),
        [urls.statusUrl]: json(p.status),
        [urls.url]: raw(p.text),
      }),
    });
    expect(res.status).toBe('ready');
    expect(res.errorCode).toBeNull();
  });

  it('retries once under a content-addressed URL when a stale cache served the old dataset', async () => {
    const fresh = await published();
    const staleDataset = real();
    staleDataset.periods[0]!.metrics.commitsObserved = { status: 'observed', value: 1 };
    const stale = await published(staleDataset);
    const seen: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const u = String(input);
      seen.push(u);
      if (u.startsWith(urls.manifestUrl)) return new Response(JSON.stringify(fresh.manifest));
      if (u.startsWith(urls.statusUrl)) return new Response(JSON.stringify(fresh.status));
      return new Response(u.includes('?v=') ? fresh.text : stale.text);
    };
    const res = await loadPublicDataset({ ...urls, fetchImpl });
    expect(res.status).toBe('ready');
    expect(seen.some((u) => u.includes(`?v=${fresh.sha}`))).toBe(true);
  });

  it('a persistent mismatch is never rendered: keeps the previous snapshot as stale, or errors', async () => {
    const fresh = await published();
    const other = await published({ ...real(), generatedAt: '2026-02-05T12:00:01Z' });
    const fetchImpl = server({
      [urls.manifestUrl]: json(fresh.manifest),
      [urls.statusUrl]: json(fresh.status),
      [urls.url]: raw(other.text),
    });
    const first = await loadPublicDataset({ ...urls, fetchImpl });
    expect(first).toMatchObject({ status: 'error', errorCode: 'SNAPSHOT_MISMATCH', dataset: null });
    const prev = real();
    const again = await loadPublicDataset({ ...urls, fetchImpl }, prev);
    expect(again).toMatchObject({ status: 'ready', stale: true, errorCode: 'SNAPSHOT_MISMATCH' });
  });

  it('status.invalidated blocks the dataset even though every file is served and consistent', async () => {
    const p = await published();
    const res = await loadPublicDataset(
      {
        ...urls,
        fetchImpl: server({
          [urls.manifestUrl]: json(p.manifest),
          [urls.statusUrl]: json({ ...p.status, invalidated: true }),
          [urls.url]: raw(p.text),
        }),
      },
      real(),
    );
    expect(res).toMatchObject({ status: 'blocked', errorCode: 'INVALIDATED', dataset: null });
  });

  it('missing manifest is not trusted (no silent fallback to an unverified dataset)', async () => {
    const p = await published();
    const res = await loadPublicDataset({
      ...urls,
      fetchImpl: server({ [urls.statusUrl]: json(p.status), [urls.url]: raw(p.text) }),
    });
    expect(res.status).toBe('error');
    expect(res.errorCode).toBe('MANIFEST_INVALID');
  });

  it('timeout while loading the manifest is transient', async () => {
    const p = await published();
    const fetchImpl: typeof fetch = (input, init) => {
      const u = String(input);
      if (u.startsWith(urls.url)) return Promise.resolve(new Response(p.text));
      const abort = () => Object.assign(new Error('x'), { name: 'AbortError' });
      return new Promise((_r, reject) => {
        if (init?.signal?.aborted) reject(abort());
        init?.signal?.addEventListener('abort', () => reject(abort()));
      });
    };
    const res = await loadPublicDataset({ ...urls, fetchImpl, timeoutMs: 5 }, real());
    expect(res).toMatchObject({ status: 'ready', stale: true, errorCode: 'TIMEOUT' });
  });
});

describe('automatic refresh backoff', () => {
  it('returns to the base interval after success and backs off (capped) after failures', () => {
    const ok = { status: 'ready', dataset: null, stale: false, errorCode: null } as const;
    const bad = { ...ok, errorCode: 'TIMEOUT' } as const;
    expect(nextPollDelay(POLL_BASE_MS * 4, ok)).toBe(POLL_BASE_MS);
    expect(nextPollDelay(POLL_BASE_MS, bad)).toBe(POLL_BASE_MS * 2);
    expect(nextPollDelay(POLL_MAX_MS, bad)).toBe(POLL_MAX_MS);
    expect(nextPollDelay(POLL_BASE_MS, null)).toBe(POLL_BASE_MS * 2);
  });
});
