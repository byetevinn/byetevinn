import type { EventKind, NormalizedEvent } from '@byetevinn/collection';
import type { SourceId } from '@byetevinn/contracts';

export interface Gap {
  from: string;
  to: string;
  reason: string;
}

/** API budget shared by every collector using the same credential (never per module). */
export interface Budget {
  remaining(): number;
  /** Records `n` requests actually spent (REST calls, or GraphQL cost units reported by the collector). */
  spend(n: number): void;
}

export const createBudget = (limit: number): Budget => {
  let left = limit;
  return { remaining: () => left, spend: (n) => void (left -= n) };
};

export interface CollectRequest {
  sourceId: string;
  /** UTC instants, inclusive. */
  window: { from: string; to: string };
  /** Opaque resume position returned by a previous page; null starts the window. */
  cursor: string | null;
  budget: Budget;
  signal?: AbortSignal | undefined;
}

export interface CollectResult {
  events: NormalizedEvent[];
  /** Events known to be gone upstream (only trusted when the whole window was enumerated). */
  remove: Array<{ id: string; occurredAt: string }>;
  /** Next page, or null when the window is exhausted. */
  cursor: string | null;
  gaps: Gap[];
}

export interface Collector {
  /** Stable checkpoint name. */
  name: string;
  kind: SourceId;
  /** Event kinds this collector owns (reconciliation only removes within these). */
  kinds: readonly EventKind[];
  collect(req: CollectRequest): Promise<CollectResult>;
}

export interface PipelineSource {
  id: string;
  /** Source kinds this source can serve (e.g. a repository: commits, prs, issues, reviews). */
  kinds: readonly SourceId[];
}

export interface Authorization {
  /** Sources authorized for collection. A new accessible source is never authorized automatically. */
  collect: ReadonlySet<string>;
  /** Sources whose aggregates may be disclosed; independent of collection. */
  disclose: ReadonlySet<string>;
}

export type { NormalizedEvent };
