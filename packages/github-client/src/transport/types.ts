export interface TransportRequest {
  method: 'GET' | 'POST';
  /** REST route such as `/search/issues`, or `/graphql`. */
  url: string;
  params?: Record<string, unknown>;
  headers?: Record<string, string>;
  signal?: AbortSignal | undefined;
  /** Conservative GraphQL point reservation before execution (reconciled with `rateLimit.cost`). */
  estimatedCost?: number | undefined;
}

export interface TransportResponse {
  status: number;
  headers: Record<string, string>;
  data: unknown;
}

/** Single injectable seam: real Octokit adapter in production, deterministic fakes in tests. */
export type Transport = (req: TransportRequest) => Promise<TransportResponse>;

export type ResourceKind = 'core' | 'search' | 'graphql';

export interface ResourceTelemetry {
  requests: number;
  retries: number;
  failures: number;
  notModified: number;
  limit: number | null;
  remaining: number | null;
  resetEpochSec: number | null;
}

export interface Telemetry {
  requests: number;
  retries: number;
  failures: number;
  notModified: number;
  durationMs: number;
  graphqlCost: number;
  rateRemaining: number | null;
  bytes: number;
  byResource: Record<ResourceKind, ResourceTelemetry>;
}
