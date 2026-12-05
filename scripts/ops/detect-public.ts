import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import {
  createOpaqueSignal,
  evaluatePublicProbe,
  type OpaqueSignal,
} from '../../apps/collector/src/pipeline/signal.js';

interface ProbeCache {
  etag: string | null;
  lastDispatchAtMs: number | null;
}

export interface DetectResult {
  dispatch: boolean;
  reason: string;
  httpStatus: number;
  signal?: OpaqueSignal;
}

function readCache(path: string): ProbeCache {
  if (!existsSync(path)) return { etag: null, lastDispatchAtMs: null };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<ProbeCache>;
    return {
      etag: typeof parsed.etag === 'string' ? parsed.etag : null,
      lastDispatchAtMs:
        typeof parsed.lastDispatchAtMs === 'number' ? parsed.lastDispatchAtMs : null,
    };
  } catch {
    return { etag: null, lastDispatchAtMs: null };
  }
}

function writeCache(path: string, cache: ProbeCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cache, null, 2) + '\n');
}

/**
 * Public-only 5-minute probe: checks public user events via conditional ETag without private
 * credentials or private repository metadata, and emits at most an opaque dispatch signal.
 */
export async function runPublicDetect(opts: {
  login: string;
  cacheFile: string;
  now?: () => number;
  signalSecret?: string;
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
  const res = await fetchFn(`https://api.github.com/users/${opts.login}/events/public?per_page=1`, {
    headers,
  });
  const nextEtag = res.headers.get('etag') ?? prev.etag;
  const decision = evaluatePublicProbe({
    httpStatus: res.status,
    previousEtag: prev.etag,
    nextEtag,
    lastDispatchAtMs: prev.lastDispatchAtMs,
    nowMs,
  });

  if (decision.dispatch) {
    const signal = createOpaqueSignal({
      now,
      ...(opts.signalSecret !== undefined && { secret: opts.signalSecret }),
    });
    writeCache(opts.cacheFile, { etag: nextEtag, lastDispatchAtMs: nowMs });
    return { dispatch: true, reason: decision.reason, httpStatus: res.status, signal };
  }
  if (res.status === 200 && nextEtag !== prev.etag) {
    writeCache(opts.cacheFile, { etag: nextEtag, lastDispatchAtMs: prev.lastDispatchAtMs });
  }
  return { dispatch: false, reason: decision.reason, httpStatus: res.status };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({
    options: {
      login: { type: 'string', default: 'byetevinn' },
      cache: { type: 'string', default: '.cache/public-probe.json' },
    },
  });
  const secret = process.env['BYETEVINN_SIGNAL_SECRET'];
  const out = await runPublicDetect({
    login: values.login ?? 'byetevinn',
    cacheFile: values.cache ?? '.cache/public-probe.json',
    ...(secret !== undefined && { signalSecret: secret }),
  });
  console.log(JSON.stringify(out));
}
