import type { Telemetry } from '../transport/types.js';

export function createTelemetry(): { value: Telemetry; snapshot: () => Telemetry } {
  const value: Telemetry = {
    requests: 0,
    retries: 0,
    failures: 0,
    notModified: 0,
    durationMs: 0,
    graphqlCost: 0,
    rateRemaining: null,
  };
  return { value, snapshot: () => ({ ...value }) };
}
