import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';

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
   * Public invalidation marker (static-hosting friendly: a small JSON file next to the dataset).
   * Interim contract until the publisher's status file (Wave 04) defines the final one:
   * `{ "invalidated": true }` blocks the dataset regardless of HTTP status.
   */
  invalidationUrl?: string;
}

/** HTTP statuses that mean "access revoked / gone": the previous snapshot must NOT be reused. */
const PERMANENT_HTTP = new Set([401, 403, 410]);
/** Transient failures keep the previous snapshot only because it was validated when loaded. */
const isTransientHttp = (status: number): boolean => status === 429 || status >= 500;

const blocked = (errorCode: string): DatasetState => ({
  status: 'blocked',
  dataset: null,
  stale: false,
  errorCode,
});

async function isInvalidated(
  url: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const res = await fetchFn(url, {
      signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const body: unknown = await res.json();
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { invalidated?: unknown }).invalidated === true
    );
  } catch {
    return false;
  }
}

const DEFAULT_URL = `${import.meta.env.BASE_URL ?? '/'}data/approved.json`;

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
    if (opts.invalidationUrl && (await isInvalidated(opts.invalidationUrl, fetchFn, ctrl.signal))) {
      return blocked('INVALIDATED');
    }
    const res = await fetchFn(opts.url ?? DEFAULT_URL, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) {
      return { status: 'empty', dataset: null, stale: false, errorCode: 'DATASET_NOT_FOUND' };
    }
    if (PERMANENT_HTTP.has(res.status)) return blocked(`HTTP_${res.status}`);
    if (!res.ok) {
      if (!isTransientHttp(res.status)) {
        return { status: 'error', dataset: null, stale: false, errorCode: `HTTP_${res.status}` };
      }
      return {
        status: previousValid ? 'ready' : 'error',
        dataset: previousValid,
        stale: previousValid !== null,
        errorCode: `HTTP_${res.status}`,
      };
    }
    const raw: unknown = await res.json();
    const parsed = PublicDatasetSchema.safeParse(raw);
    if (!parsed.success) {
      return { status: 'error', dataset: null, stale: false, errorCode: 'SCHEMA_INVALID' };
    }
    if (parsed.data.synthetic && !opts.previewMode) {
      return { status: 'error', dataset: null, stale: false, errorCode: 'SYNTHETIC_REJECTED' };
    }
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
