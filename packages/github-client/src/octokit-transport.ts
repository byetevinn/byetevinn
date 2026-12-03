import { Octokit } from '@octokit/core';
import type { Transport, TransportResponse } from './types.js';

function normalizeHeaders(h: Record<string, unknown> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
}

/** Production transport. The token is injected by the caller and never logged or stored here. */
export function createOctokitTransport(auth?: string): Transport {
  const octokit = new Octokit(auth ? { auth } : {});
  return async (req): Promise<TransportResponse> => {
    const route = req.url === '/graphql' ? 'POST /graphql' : `${req.method} ${req.url}`;
    try {
      const res = await octokit.request(route, {
        ...req.params,
        headers: req.headers ?? {},
        request: req.signal ? { signal: req.signal } : {},
      });
      return { status: res.status, headers: normalizeHeaders(res.headers), data: res.data };
    } catch (e) {
      const err = e as { status?: number; response?: { headers?: Record<string, unknown> } };
      // HTTP errors (including 304) become responses; the client classifies them.
      if (typeof err.status === 'number') {
        return { status: err.status, headers: normalizeHeaders(err.response?.headers), data: null };
      }
      throw e;
    }
  };
}
