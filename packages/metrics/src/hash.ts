import { createHash } from 'node:crypto';
import type { PublicDataset } from '@byetevinn/contracts';

/** Deterministic JSON (sorted keys, `undefined` dropped). */
export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, x]) => [k, sort(x)]),
          )
        : v;
  return JSON.stringify(sort(value));
}

const h = (v: unknown): string => createHash('sha256').update(canonicalJson(v)).digest('hex');

/** Digest of the private authorization fingerprint, comparable without recomputing a dataset. */
export const authorizationHash = (fingerprint: string): string => h(fingerprint);

export interface ContentHashes {
  metrics: string;
  coverage: string;
  methodology: string;
  authorization: string;
  /** Changes iff any of the above changes. Volatile timestamps and sync status are excluded. */
  content: string;
}

/**
 * Hashes independent of volatile fields (`generatedAt`, last query/change/reconcile timestamps and
 * sync state). `authorizationFingerprint` is a private digest of the disclosure allowlist: the
 * allowlist itself never enters the public dataset.
 */
export function contentHashes(d: PublicDataset, authorizationFingerprint: string): ContentHashes {
  const metrics = h({ periods: d.periods, records: d.records, languages: d.languages });
  const coverage = h(d.coverage);
  const methodology = h({
    schemaVersion: d.schemaVersion,
    methodologyVersion: d.methodologyVersion,
    tz: d.displayTimezone,
  });
  const authorization = authorizationHash(authorizationFingerprint);
  return {
    metrics,
    coverage,
    methodology,
    authorization,
    content: h([metrics, coverage, methodology, authorization]),
  };
}

export type ChangeKind =
  'none' | 'status-only' | 'coverage' | 'methodology' | 'authorization' | 'metrics';

/** Most significant difference (authorization > methodology > metrics > coverage > status). */
export function classifyChange(
  prev: ContentHashes | null,
  next: ContentHashes,
  prevStatus: string,
  nextStatus: string,
): ChangeKind {
  if (!prev) return 'metrics';
  if (prev.authorization !== next.authorization) return 'authorization';
  if (prev.methodology !== next.methodology) return 'methodology';
  if (prev.metrics !== next.metrics) return 'metrics';
  if (prev.coverage !== next.coverage) return 'coverage';
  return prevStatus !== nextStatus ? 'status-only' : 'none';
}

/** Authorization/methodology changes invalidate the previously published result; other kinds do not. */
export const invalidatesPrevious = (k: ChangeKind): boolean =>
  k === 'authorization' || k === 'methodology';
