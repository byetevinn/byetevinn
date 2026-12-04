import { StatusViewSchema } from './snapshot-verify.js';

/** HTTP statuses that mean "access revoked / gone": nothing previously loaded may be reused. */
export const PERMANENT_HTTP = new Set([401, 403, 410]);
/** Transient failures: a previously VALIDATED snapshot may be kept (flagged stale), nothing new accepted. */
export const isTransientHttp = (status: number): boolean => status === 429 || status >= 500;

export type Probe =
  | { kind: 'ok'; body: unknown }
  | { kind: 'absent' }
  | { kind: 'permanent'; http: number }
  | { kind: 'corrupt' }
  | { kind: 'transient'; code: string };

/** Reads one small JSON control file (never cached) and classifies every outcome explicitly. */
export async function probeJson(
  url: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<Probe> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw e; // timeout/supersede: handled by the caller
    return { kind: 'transient', code: 'NETWORK_ERROR' };
  }
  if (res.status === 404) return { kind: 'absent' };
  if (PERMANENT_HTTP.has(res.status)) return { kind: 'permanent', http: res.status };
  if (!res.ok) return { kind: 'transient', code: `HTTP_${res.status}` };
  try {
    return { kind: 'ok', body: (await res.json()) as unknown };
  } catch {
    return { kind: 'corrupt' };
  }
}

export type StatusRead =
  | { kind: 'valid'; sha: string }
  | { kind: 'invalidated' }
  | { kind: 'absent' }
  | { kind: 'permanent'; http: number }
  | { kind: 'corrupt' }
  | { kind: 'transient'; code: string };

/**
 * The status file is the ONLY evidence that published data is still valid. Anything but a readable,
 * schema-valid, non-invalidated status is "no evidence": permanent (revoked), absent, corrupt and
 * invalidated block; only a transient failure may keep an already validated snapshot (stale).
 */
export async function readStatus(
  url: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<StatusRead> {
  const p = await probeJson(url, fetchFn, signal);
  if (p.kind !== 'ok') return p;
  const parsed = StatusViewSchema.safeParse(p.body);
  if (!parsed.success) return { kind: 'corrupt' };
  return parsed.data.invalidated
    ? { kind: 'invalidated' }
    : { kind: 'valid', sha: parsed.data.snapshotSha256 };
}
