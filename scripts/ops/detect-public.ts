import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createOpaqueSignal,
  evaluatePublicProbe,
  type OpaqueSignal,
} from '../../apps/collector/src/pipeline/signal.js';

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

const EMPTY_CACHE: ProbeCache = {
  etag: null,
  lastDispatchedEtag: null,
  lastDispatchAtMs: null,
  pendingDispatch: false,
  dispatchWindowDate: null,
  dispatchesToday: 0,
};

const utcDateKey = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

const effectiveDailyCount = (c: ProbeCache, nowMs: number): number =>
  c.dispatchWindowDate === utcDateKey(nowMs) ? c.dispatchesToday : 0;

function readCache(path: string): ProbeCache {
  if (!existsSync(path)) return { ...EMPTY_CACHE };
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
    return { ...EMPTY_CACHE };
  }
}

function writeCache(path: string, cache: ProbeCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cache, null, 2) + '\n');
}

function isSelfPublicationOnly(bodyText: string): boolean {
  try {
    const events = JSON.parse(bodyText) as Array<{ type?: string; payload?: { ref?: string } }>;
    if (!Array.isArray(events) || events.length === 0) return false;
    return events.every((e) => e.type === 'PushEvent' && e.payload?.ref === 'refs/heads/generated');
  } catch {
    return false;
  }
}

/** Confirms durable delivery after the remote repository_dispatch call returned 2xx. */
export function confirmPublicDispatch(cacheFile: string, nowMs = Date.now()): void {
  const prev = readCache(cacheFile);
  writeCache(cacheFile, {
    ...prev,
    lastDispatchedEtag: prev.etag,
    lastDispatchAtMs: nowMs,
    pendingDispatch: false,
    dispatchWindowDate: utcDateKey(nowMs),
    dispatchesToday: effectiveDailyCount(prev, nowMs) + 1,
  });
}

/**
 * Public-only 5-minute probe: checks public user events via conditional ETag without private
 * credentials or private repository metadata, persisting pending changes until delivery is confirmed.
 */
export async function runPublicDetect(opts: {
  login: string;
  cacheFile: string;
  now?: () => number;
  signalSecret?: string;
  maxDispatchesPerDay?: number;
  fetchImpl?: typeof fetch;
}): Promise<DetectResult> {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(opts.login)) {
    throw new Error('invalid login');
  }
  const now = opts.now ?? Date.now;
  const nowMs = now();
  const prev = readCache(opts.cacheFile);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'byetevinn-public-detector',
  };
  if (prev.etag) headers['If-None-Match'] = prev.etag;

  const fetchFn = opts.fetchImpl ?? fetch;
  const res = await fetchFn(`https://api.github.com/users/${opts.login}/events/public?per_page=5`, {
    headers,
  });
  const nextEtag = res.headers.get('etag') ?? prev.etag;
  const body = res.status === 200 ? await res.text() : '';
  const selfPublicationOnly = res.status === 200 && isSelfPublicationOnly(body);

  const decision = evaluatePublicProbe({
    httpStatus: res.status,
    previousEtag: prev.etag,
    lastDispatchedEtag: prev.lastDispatchedEtag,
    pendingDispatch: prev.pendingDispatch,
    nextEtag,
    lastDispatchAtMs: prev.lastDispatchAtMs,
    nowMs,
    dispatchesToday: effectiveDailyCount(prev, nowMs),
    ...(opts.maxDispatchesPerDay !== undefined && {
      maxDispatchesPerDay: opts.maxDispatchesPerDay,
    }),
    selfPublicationOnly,
  });

  // Always persist ETag and pending state BEFORE dispatch so a failed POST or 304 after cooldown never drops a change.
  const updatedEtag = res.status === 200 ? nextEtag : prev.etag;
  writeCache(opts.cacheFile, {
    etag: updatedEtag,
    lastDispatchedEtag: prev.lastDispatchedEtag,
    lastDispatchAtMs: prev.lastDispatchAtMs,
    pendingDispatch: decision.pendingDispatch,
    dispatchWindowDate: prev.dispatchWindowDate,
    dispatchesToday: prev.dispatchesToday,
  });

  if (decision.dispatch) {
    const signal = createOpaqueSignal({
      now,
      ...(opts.signalSecret !== undefined && { secret: opts.signalSecret }),
    });
    return {
      dispatch: true,
      pendingDispatch: true,
      reason: decision.reason,
      httpStatus: res.status,
      signal,
    };
  }
  return {
    dispatch: false,
    pendingDispatch: decision.pendingDispatch,
    reason: decision.reason,
    httpStatus: res.status,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      login: { type: 'string', default: 'byetevinn' },
      cache: { type: 'string', default: '.cache/public-probe.json' },
      confirm: { type: 'boolean', default: false },
    },
  });
  const cacheFile = values.cache ?? '.cache/public-probe.json';
  if (values.confirm) {
    confirmPublicDispatch(cacheFile);
    console.log(JSON.stringify({ confirmed: true }));
    process.exit(0);
  }
  const secret = process.env['BYETEVINN_SIGNAL_SECRET'];
  const out = await runPublicDetect({
    login: values.login ?? 'byetevinn',
    cacheFile,
    ...(secret !== undefined && { signalSecret: secret }),
  });
  console.log(JSON.stringify(out));
}
