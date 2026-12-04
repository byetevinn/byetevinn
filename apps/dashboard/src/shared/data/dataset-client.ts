import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import {
  isTransientHttp,
  PERMANENT_HTTP,
  probeJson,
  readStatus,
  type StatusRead,
} from './remote-probe.js';
import { sha256Text, verifySnapshot } from './snapshot-verify.js';

export type DatasetStatus = 'loading' | 'ready' | 'empty' | 'error' | 'blocked';

export interface DatasetState {
  status: DatasetStatus;
  dataset: PublicDataset | null;
  stale: boolean;
  errorCode: string | null;
}

export interface LoadOptions {
  url?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  previewMode?: boolean;
  previewLoader?: () => Promise<PublicDataset>;
  /** Caller-owned cancellation (e.g. a newer refresh supersedes this one). */
  signal?: AbortSignal;
  /**
   * Public manifest/status of the snapshot. When set, the dataset bytes must match the manifest and
   * the status (one consistent snapshot); a mixture is never rendered. A first mismatch is retried
   * once under a content-addressed URL (`?v=<sha256>`) to defeat stale CDN/browser caches.
   */
  manifestUrl?: string;
  statusUrl?: string;
}

const blocked = (errorCode: string): DatasetState => ({
  status: 'blocked',
  dataset: null,
  stale: false,
  errorCode,
});

const failed = (errorCode: string): DatasetState => ({
  status: 'error',
  dataset: null,
  stale: false,
  errorCode,
});

/** Keeps the previously VALIDATED snapshot (stale) only for transient failures, never for revocation/corruption. */
const keepPrevious = (previous: PublicDataset | null, errorCode: string): DatasetState => ({
  status: previous ? 'ready' : 'error',
  dataset: previous,
  stale: previous !== null,
  errorCode,
});

/** Maps a non-valid status read to the fail-closed outcome; `null` means "valid, carry on". */
function statusOutcome(r: StatusRead, previous: PublicDataset | null): DatasetState | null {
  switch (r.kind) {
    case 'valid':
      return null;
    case 'invalidated':
      return blocked('INVALIDATED');
    case 'permanent':
      return blocked(`HTTP_${r.http}`);
    case 'absent':
      return blocked('STATUS_MISSING');
    case 'corrupt':
      return blocked('STATUS_INVALID');
    case 'transient':
      return keepPrevious(previous, r.code);
  }
}

/**
 * Where the data is read from. Production reads the `generated` branch independently of the app
 * build (VITE_DATA_BASE_URL, ending in `/`), so publishing metrics never requires a new deploy.
 */
export const DATA_BASE: string =
  (import.meta.env.VITE_DATA_BASE_URL as string | undefined) ?? import.meta.env.BASE_URL ?? '/';
const DEFAULT_URL = `${DATA_BASE}data/approved.json`;

export const defaultSnapshotUrls = (): {
  manifestUrl: string;
  statusUrl: string;
} => ({ manifestUrl: `${DATA_BASE}data/manifest.json`, statusUrl: `${DATA_BASE}data/status.json` });

/**
 * Loads and validates the public approved dataset. Never falls back to synthetic fixtures in
 * production builds, and never retains a dataset that violates schema or synthetic boundaries.
 */
export async function loadPublicDataset(
  opts: LoadOptions = {},
  previousValid: PublicDataset | null = null,
): Promise<DatasetState> {
  if (opts.previewMode && opts.previewLoader) {
    const data = await opts.previewLoader();
    const parsed = PublicDatasetSchema.safeParse(data);
    if (!parsed.success || !parsed.data.synthetic) {
      return { status: 'error', dataset: null, stale: false, errorCode: 'PREVIEW_INVALID' };
    }
    return { status: 'ready', dataset: parsed.data, stale: false, errorCode: null };
  }

  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 8_000);
  const onExternalAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onExternalAbort);
  try {
    const url = opts.url ?? DEFAULT_URL;
    const get = (u: string, bust = false) =>
      fetchFn(u, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' },
        ...(bust && { cache: 'no-store' as const }),
      });
    // Evidence of validity first: no readable, non-invalidated status = nothing is shown.
    let statusSha: string | null = null;
    if (opts.statusUrl) {
      const first = await readStatus(opts.statusUrl, fetchFn, ctrl.signal);
      if (first.kind === 'absent') {
        // Before the very first publication neither file exists (empty); a dataset without status is not valid.
        const probe = await get(url);
        return probe.status === 404
          ? { status: 'empty', dataset: null, stale: false, errorCode: 'DATASET_NOT_FOUND' }
          : blocked('STATUS_MISSING');
      }
      const out = statusOutcome(first, previousValid);
      if (out) return out;
      statusSha = (first as { sha: string }).sha;
    }
    const res = await get(url);
    if (res.status === 404) {
      return { status: 'empty', dataset: null, stale: false, errorCode: 'DATASET_NOT_FOUND' };
    }
    if (PERMANENT_HTTP.has(res.status)) return blocked(`HTTP_${res.status}`);
    if (!res.ok) {
      if (!isTransientHttp(res.status)) return failed(`HTTP_${res.status}`);
      return keepPrevious(previousValid, `HTTP_${res.status}`);
    }
    let text = await res.text();
    if (opts.manifestUrl) {
      const m = await probeJson(opts.manifestUrl, fetchFn, ctrl.signal);
      if (m.kind === 'permanent') return blocked(`HTTP_${m.http}`);
      if (m.kind === 'transient') return keepPrevious(previousValid, m.code);
      if (m.kind !== 'ok') return failed('MANIFEST_INVALID'); // absent or corrupt: no evidence
      let verdict = await verifySnapshot(
        text,
        m.body,
        statusSha === null
          ? undefined
          : { schemaVersion: '1.0.0', snapshotSha256: statusSha, invalidated: false },
      );
      if (!verdict.ok && verdict.code === 'SNAPSHOT_MISMATCH') {
        const sha = (m.body as { snapshotSha256?: string } | undefined)?.snapshotSha256;
        if (sha && /^[0-9a-f]{64}$/.test(sha)) {
          const retry = await get(`${url}?v=${sha}`, true);
          if (retry.ok) {
            text = await retry.text();
            verdict = await verifySnapshot(
              text,
              m.body,
              statusSha === null
                ? undefined
                : { schemaVersion: '1.0.0', snapshotSha256: statusSha, invalidated: false },
            );
          }
        }
      }
      // A mixture (stale CDN, publication in progress) may keep the validated previous snapshot; corruption never does.
      if (!verdict.ok)
        return verdict.code === 'MANIFEST_INVALID'
          ? failed(verdict.code)
          : keepPrevious(previousValid, verdict.code);
    } else if (statusSha !== null && (await sha256Text(text)) !== statusSha) {
      return keepPrevious(previousValid, 'STATUS_MISMATCH');
    }
    // Second read: an invalidation or a new publication may have landed while the data was read.
    if (opts.statusUrl) {
      const second = await readStatus(opts.statusUrl, fetchFn, ctrl.signal);
      const out = statusOutcome(second, previousValid);
      if (out) return out;
      if ((second as { sha: string }).sha !== statusSha)
        return keepPrevious(previousValid, 'SNAPSHOT_RACE');
    }
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return failed('SCHEMA_INVALID');
    }
    const parsed = PublicDatasetSchema.safeParse(raw);
    if (!parsed.success) return failed('SCHEMA_INVALID');
    if (parsed.data.synthetic && !opts.previewMode) return failed('SYNTHETIC_REJECTED');
    return { status: 'ready', dataset: parsed.data, stale: false, errorCode: null };
  } catch (e) {
    const isAbort = e instanceof Error && e.name === 'AbortError';
    if (opts.signal?.aborted) throw e; // superseded: the caller discards this result
    return {
      status: previousValid ? 'ready' : 'error',
      dataset: previousValid,
      stale: previousValid !== null,
      errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onExternalAbort);
  }
}
