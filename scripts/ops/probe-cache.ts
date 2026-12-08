import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { OpaqueSignal } from '../../apps/collector/src/pipeline/signal.js';

export interface ProbeCache {
  etag: string | null;
  lastDispatchedEtag: string | null;
  lastDispatchAtMs: number | null;
  pendingDispatch: boolean;
  dispatchWindowDate: string | null;
  dispatchesToday: number;
}

export interface DetectResult {
  dispatch: boolean;
  pendingDispatch: boolean;
  reason: string;
  httpStatus: number;
  signal?: OpaqueSignal;
}

export const EMPTY_PROBE_CACHE: ProbeCache = {
  etag: null,
  lastDispatchedEtag: null,
  lastDispatchAtMs: null,
  pendingDispatch: false,
  dispatchWindowDate: null,
  dispatchesToday: 0,
};

export const utcDateKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const effectiveDailyCount = (c: ProbeCache, nowMs: number): number =>
  c.dispatchWindowDate === utcDateKey(nowMs) ? c.dispatchesToday : 0;

export function readProbeCache(path: string): ProbeCache {
  if (!existsSync(path)) return { ...EMPTY_PROBE_CACHE };
  try {
    const p = JSON.parse(readFileSync(path, 'utf8')) as Partial<ProbeCache>;
    return {
      etag: typeof p.etag === 'string' ? p.etag : null,
      lastDispatchedEtag: typeof p.lastDispatchedEtag === 'string' ? p.lastDispatchedEtag : null,
      lastDispatchAtMs: typeof p.lastDispatchAtMs === 'number' ? p.lastDispatchAtMs : null,
      pendingDispatch: p.pendingDispatch === true,
      dispatchWindowDate: typeof p.dispatchWindowDate === 'string' ? p.dispatchWindowDate : null,
      dispatchesToday:
        typeof p.dispatchesToday === 'number' && Number.isFinite(p.dispatchesToday)
          ? Math.max(0, Math.floor(p.dispatchesToday))
          : 0,
    };
  } catch {
    return { ...EMPTY_PROBE_CACHE };
  }
}

export function writeProbeCache(path: string, cache: ProbeCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cache, null, 2) + '\n');
}

export function isSelfPublicationOnly(bodyText: string): boolean {
  try {
    const events = JSON.parse(bodyText) as Array<{ type?: string; payload?: { ref?: string } }>;
    if (!Array.isArray(events) || events.length === 0) return false;
    return events.every((e) => e.type === 'PushEvent' && e.payload?.ref === 'refs/heads/generated');
  } catch {
    return false;
  }
}

/** Confirms durable delivery after a 2xx dispatch response. */
export function confirmDispatch(cacheFile: string, nowMs = Date.now()): void {
  const prev = readProbeCache(cacheFile);
  writeProbeCache(cacheFile, {
    ...prev,
    lastDispatchedEtag: prev.etag,
    lastDispatchAtMs: nowMs,
    pendingDispatch: false,
    dispatchWindowDate: utcDateKey(nowMs),
    dispatchesToday: effectiveDailyCount(prev, nowMs) + 1,
  });
}
