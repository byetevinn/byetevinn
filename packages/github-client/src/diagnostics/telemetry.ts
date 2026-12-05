import type { ResourceKind, ResourceTelemetry, Telemetry } from '../transport/types.js';

const emptyRes = (): ResourceTelemetry => ({
  requests: 0,
  retries: 0,
  failures: 0,
  notModified: 0,
  limit: null,
  remaining: null,
  resetEpochSec: null,
});

export function resourceOf(url: string, headers?: Record<string, string>): ResourceKind {
  const h = headers?.['x-ratelimit-resource'];
  if (h === 'core' || h === 'search' || h === 'graphql') return h;
  if (url === '/graphql' || url.startsWith('/graphql?')) return 'graphql';
  if (url.startsWith('/search/') || url.includes('/search/')) return 'search';
  return 'core';
}

export function createTelemetry(): { value: Telemetry; snapshot: () => Telemetry } {
  const value: Telemetry = {
    requests: 0,
    retries: 0,
    failures: 0,
    notModified: 0,
    durationMs: 0,
    graphqlCost: 0,
    rateRemaining: null,
    bytes: 0,
    byResource: { core: emptyRes(), search: emptyRes(), graphql: emptyRes() },
  };
  return {
    value,
    snapshot: () => ({
      ...value,
      byResource: {
        core: { ...value.byResource.core },
        search: { ...value.byResource.search },
        graphql: { ...value.byResource.graphql },
      },
    }),
  };
}
