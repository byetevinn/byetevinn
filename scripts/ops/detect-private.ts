import { parseArgs } from 'node:util';
import {
  createOpaqueSignal,
  evaluatePublicProbe,
} from '../../apps/collector/src/pipeline/signal.js';
import {
  confirmDispatch,
  effectiveDailyCount,
  isSelfPublicationOnly,
  readProbeCache,
  writeProbeCache,
  type DetectResult,
} from './probe-cache.js';

export const confirmPrivateDispatch = confirmDispatch;

const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

async function fetchWithRetry(
  url: string,
  headers: Record<string, string>,
  fetchFn: typeof fetch,
  sleepFn: (ms: number) => Promise<void>,
  maxAttempts = 3,
): Promise<Response | null> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchFn(url, { headers });
      if (!RETRYABLE.has(res.status) || attempt === maxAttempts) return res;
    } catch {
      if (attempt === maxAttempts) return null;
    }
    await sleepFn(attempt * 500);
  }
  return null;
}

/**
 * Private authenticated change probe for the **private state repository** only.
 * Uses `SOURCE_READ_TOKEN` against `/users/<login>/events` with conditional ETag, bounded retry,
 * 15-min cooldown, 12/day cap, and safe fallback without leaking repo metadata or tokens.
 */
export async function runPrivateDetect(opts: {
  login: string;
  cacheFile: string;
  token?: string;
  now?: () => number;
  signalSecret?: string;
  maxDispatchesPerDay?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
}): Promise<DetectResult> {
  if (!LOGIN_RE.test(opts.login)) throw new Error('invalid login');
  const prev = readProbeCache(opts.cacheFile);
  if (!opts.token || opts.token.trim().length === 0) {
    return {
      dispatch: false,
      pendingDispatch: prev.pendingDispatch,
      reason: 'missing-token',
      httpStatus: 0,
    };
  }
  const now = opts.now ?? Date.now;
  const nowMs = now();
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${opts.token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'byetevinn-private-detector',
  };
  if (prev.etag) headers['If-None-Match'] = prev.etag;

  const sleepFn = opts.sleepImpl ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const res = await fetchWithRetry(
    `https://api.github.com/users/${opts.login}/events?per_page=5`,
    headers,
    opts.fetchImpl ?? fetch,
    sleepFn,
  );
  if (!res || (res.status !== 200 && res.status !== 304)) {
    return {
      dispatch: false,
      pendingDispatch: prev.pendingDispatch,
      reason: 'probe-error',
      httpStatus: res?.status ?? 0,
    };
  }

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

  writeProbeCache(opts.cacheFile, {
    etag: res.status === 200 ? nextEtag : prev.etag,
    lastDispatchedEtag: prev.lastDispatchedEtag,
    lastDispatchAtMs: prev.lastDispatchAtMs,
    pendingDispatch: decision.pendingDispatch,
    dispatchWindowDate: prev.dispatchWindowDate,
    dispatchesToday: prev.dispatchesToday,
  });

  if (!decision.dispatch) {
    return {
      dispatch: false,
      pendingDispatch: decision.pendingDispatch,
      reason: decision.reason,
      httpStatus: res.status,
    };
  }
  return {
    dispatch: true,
    pendingDispatch: true,
    reason: decision.reason,
    httpStatus: res.status,
    signal: createOpaqueSignal({
      now,
      origin: 'private-detector',
      ...(opts.signalSecret !== undefined && { secret: opts.signalSecret }),
    }),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      login: { type: 'string', default: 'byetevinn' },
      cache: { type: 'string', default: '.cache/private-probe.json' },
      confirm: { type: 'boolean', default: false },
    },
  });
  const cacheFile = values.cache ?? '.cache/private-probe.json';
  if (values.confirm) {
    confirmPrivateDispatch(cacheFile);
    console.log(JSON.stringify({ confirmed: true }));
    process.exit(0);
  }
  const signalSecret =
    process.env['PUBLIC_SIGNAL_SECRET'] ?? process.env['BYETEVINN_SIGNAL_SECRET'];
  const out = await runPrivateDetect({
    login: values.login ?? 'byetevinn',
    cacheFile,
    ...(process.env['SOURCE_READ_TOKEN'] !== undefined && {
      token: process.env['SOURCE_READ_TOKEN'],
    }),
    ...(signalSecret !== undefined && { signalSecret }),
  });
  console.log(JSON.stringify(out));
}
