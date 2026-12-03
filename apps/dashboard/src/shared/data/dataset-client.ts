import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';

export type DatasetStatus = 'loading' | 'ready' | 'empty' | 'error';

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
  try {
    const res = await fetchFn(opts.url ?? DEFAULT_URL, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.status === 404) {
      return { status: 'empty', dataset: null, stale: false, errorCode: 'DATASET_NOT_FOUND' };
    }
    if (!res.ok) {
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
    return {
      status: previousValid ? 'ready' : 'error',
      dataset: previousValid,
      stale: previousValid !== null,
      errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}
