import { describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { loadPublicDataset } from '../dataset-client.js';
import { sha256Text } from '../snapshot-verify.js';

const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const urls = {
  url: 'https://d.test/data/approved.json',
  manifestUrl: 'https://d.test/data/manifest.json',
  statusUrl: 'https://d.test/data/status.json',
};

async function snap(d = real()) {
  const text = JSON.stringify(d) + '\n';
  const sha = await sha256Text(text);
  return {
    text,
    sha,
    manifest: {
      schemaVersion: '1.0.0',
      snapshotSha256: sha,
      files: { 'data/approved.json': { sha256: sha, bytes: text.length } },
    },
    status: (over: object = {}) => ({
      schemaVersion: '1.0.0',
      snapshotSha256: sha,
      invalidated: false,
      ...over,
    }),
  };
}

type Route = () => Response | Promise<Response>;
/** Routes are consumed in order per URL when an array is given (to model the second read). */
function server(routes: Record<string, Route | Route[]>): typeof fetch {
  const calls: Record<string, number> = {};
  return async (input) => {
    const u = String(input).split('?')[0]!;
    const r = routes[u];
    if (!r) return new Response('', { status: 404 });
    const i = (calls[u] = (calls[u] ?? -1) + 1);
    return Array.isArray(r) ? r[Math.min(i, r.length - 1)]!() : r();
  };
}
const json =
  (v: unknown, status = 200): Route =>
  () =>
    new Response(JSON.stringify(v), { status });
const text =
  (t: string, status = 200): Route =>
  () =>
    new Response(t, { status });

describe('F46: status is the evidence of validity (fail closed)', () => {
  it('valid status + manifest + dataset is shown', async () => {
    const s = await snap();
    const res = await loadPublicDataset({
      ...urls,
      fetchImpl: server({
        [urls.url]: text(s.text),
        [urls.manifestUrl]: json(s.manifest),
        [urls.statusUrl]: json(s.status()),
      }),
    });
    expect(res).toMatchObject({ status: 'ready', stale: false, errorCode: null });
  });

  it('missing status blocks even though the dataset is served', async () => {
    const s = await snap();
    const res = await loadPublicDataset(
      {
        ...urls,
        fetchImpl: server({ [urls.url]: text(s.text), [urls.manifestUrl]: json(s.manifest) }),
      },
      real(),
    );
    expect(res).toMatchObject({ status: 'blocked', errorCode: 'STATUS_MISSING', dataset: null });
  });

  it('nothing published yet (no status and no dataset) is simply empty', async () => {
    const res = await loadPublicDataset({ ...urls, fetchImpl: server({}) });
    expect(res.status).toBe('empty');
  });

  it.each([401, 403, 410])(
    'status %i is revocation: blocks and drops the previous snapshot',
    async (c) => {
      const s = await snap();
      const res = await loadPublicDataset(
        { ...urls, fetchImpl: server({ [urls.url]: text(s.text), [urls.statusUrl]: text('', c) }) },
        real(),
      );
      expect(res).toMatchObject({ status: 'blocked', errorCode: `HTTP_${c}`, dataset: null });
    },
  );

  it('a corrupt or schema-invalid status blocks (no evidence)', async () => {
    const s = await snap();
    for (const bad of [text('{not json'), json({ invalidated: false }), json([])]) {
      const res = await loadPublicDataset(
        { ...urls, fetchImpl: server({ [urls.url]: text(s.text), [urls.statusUrl]: bad }) },
        real(),
      );
      expect(res).toMatchObject({ status: 'blocked', errorCode: 'STATUS_INVALID', dataset: null });
    }
  });

  it('a transient status failure keeps only the previously validated snapshot, flagged stale', async () => {
    const s = await snap();
    const f = server({ [urls.url]: text(s.text), [urls.statusUrl]: text('', 503) });
    const kept = await loadPublicDataset({ ...urls, fetchImpl: f }, real());
    expect(kept).toMatchObject({ status: 'ready', stale: true, errorCode: 'HTTP_503' });
    const none = await loadPublicDataset({ ...urls, fetchImpl: f });
    expect(none).toMatchObject({ status: 'error', dataset: null });
  });

  it('invalidation that lands during the read (second status read) wins over the data just fetched', async () => {
    const s = await snap();
    const res = await loadPublicDataset(
      {
        ...urls,
        fetchImpl: server({
          [urls.url]: text(s.text),
          [urls.manifestUrl]: json(s.manifest),
          [urls.statusUrl]: [json(s.status()), json(s.status({ invalidated: true }))],
        }),
      },
      real(),
    );
    expect(res).toMatchObject({ status: 'blocked', errorCode: 'INVALIDATED', dataset: null });
  });

  it('a publication that lands between the two status reads is a race: nothing new is accepted', async () => {
    const s = await snap();
    const other = await snap({ ...real(), generatedAt: '2026-04-01T00:00:00Z' });
    const res = await loadPublicDataset(
      {
        ...urls,
        fetchImpl: server({
          [urls.url]: text(s.text),
          [urls.manifestUrl]: json(s.manifest),
          [urls.statusUrl]: [json(s.status()), json(other.status())],
        }),
      },
      real(),
    );
    expect(res).toMatchObject({ stale: true, errorCode: 'SNAPSHOT_RACE' });
  });

  it('corrupt or absent manifest never keeps the previous snapshot; a revoked one blocks', async () => {
    const s = await snap();
    const base = { [urls.url]: text(s.text), [urls.statusUrl]: json(s.status()) };
    for (const m of [text('{x'), json({ schemaVersion: '1.0.0' }), text('', 404)]) {
      const res = await loadPublicDataset(
        { ...urls, fetchImpl: server({ ...base, [urls.manifestUrl]: m }) },
        real(),
      );
      expect(res).toMatchObject({ status: 'error', errorCode: 'MANIFEST_INVALID', dataset: null });
    }
    const gone = await loadPublicDataset(
      { ...urls, fetchImpl: server({ ...base, [urls.manifestUrl]: text('', 410) }) },
      real(),
    );
    expect(gone).toMatchObject({ status: 'blocked', errorCode: 'HTTP_410', dataset: null });
  });

  it('without a manifest the dataset bytes must still match the status (stale cache)', async () => {
    const s = await snap();
    const old = await snap({ ...real(), generatedAt: '2025-01-01T00:00:00Z' });
    const res = await loadPublicDataset(
      {
        url: urls.url,
        statusUrl: urls.statusUrl,
        fetchImpl: server({ [urls.url]: text(old.text), [urls.statusUrl]: json(s.status()) }),
      },
      real(),
    );
    expect(res).toMatchObject({ stale: true, errorCode: 'STATUS_MISMATCH' });
  });

  it('bootstrap of an empty `generated` (status never + invalidated, zero digest, no files) shows no data and never zeros', async () => {
    const zero = '0'.repeat(64);
    const empty = {
      schemaVersion: '1.0.0',
      status: 'never',
      lastPublicationAt: null,
      snapshotSha256: zero,
      invalidated: true,
    };
    const manifest = { schemaVersion: '1.0.0', snapshotSha256: zero, files: {} };
    const fetchImpl = server({ [urls.statusUrl]: json(empty), [urls.manifestUrl]: json(manifest) });
    // Even when a previously validated snapshot exists, an invalidated status never keeps it.
    for (const previous of [null, real()]) {
      const res = await loadPublicDataset({ ...urls, fetchImpl }, previous);
      expect(res).toMatchObject({ status: 'blocked', errorCode: 'INVALIDATED', dataset: null });
    }
  });
});
