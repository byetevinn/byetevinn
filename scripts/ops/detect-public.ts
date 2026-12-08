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
  type ProbeCache,
} from './probe-cache.js';

export type { DetectResult, ProbeCache };
export const confirmPublicDispatch = confirmDispatch;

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
  heartbeatIntervalMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<DetectResult> {
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(opts.login)) {
    throw new Error('invalid login');
  }
  const now = opts.now ?? Date.now;
  const nowMs = now();
  const prev = readProbeCache(opts.cacheFile);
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
    ...(opts.heartbeatIntervalMs !== undefined && {
      heartbeatIntervalMs: opts.heartbeatIntervalMs,
    }),
    selfPublicationOnly,
  });

  // Always persist ETag and pending state BEFORE dispatch so a failed POST or 304 after cooldown never drops a change.
  const updatedEtag = res.status === 200 ? nextEtag : prev.etag;
  writeProbeCache(opts.cacheFile, {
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
      origin: decision.reason === 'heartbeat' ? 'public-heartbeat' : 'public-detector',
      ...(opts.signalSecret !== undefined && { secret: opts.signalSecret }),
    });
    return {
      dispatch: true,
      pendingDispatch: decision.pendingDispatch,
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
      'heartbeat-hours': { type: 'string' },
    },
  });
  const cacheFile = values.cache ?? '.cache/public-probe.json';
  if (values.confirm) {
    confirmPublicDispatch(cacheFile);
    console.log(JSON.stringify({ confirmed: true }));
    process.exit(0);
  }
  const secret = process.env['PUBLIC_SIGNAL_SECRET'] ?? process.env['BYETEVINN_SIGNAL_SECRET'];
  const hbHours = values['heartbeat-hours'] ? Number(values['heartbeat-hours']) : undefined;
  const out = await runPublicDetect({
    login: values.login ?? 'byetevinn',
    cacheFile,
    ...(secret !== undefined && { signalSecret: secret }),
    ...(hbHours !== undefined &&
      Number.isFinite(hbHours) &&
      hbHours > 0 && {
        heartbeatIntervalMs: hbHours * 60 * 60 * 1000,
      }),
  });
  console.log(JSON.stringify(out));
}
