import type { EventKind, NormalizedEvent } from '@byetevinn/collection';
import type { SourceId } from '@byetevinn/contracts';

export interface Gap {
  from: string;
  to: string;
  reason: string;
}

export { createBudget, type Budget } from '@byetevinn/github-client';
import type { Budget } from '@byetevinn/github-client';

export interface CollectRequest {
  sourceId: string;
  /** UTC instants, inclusive. */
  window: { from: string; to: string };
  /** Opaque resume position returned by a previous page; null starts the window. */
  cursor: string | null;
  budget: Budget;
  signal?: AbortSignal | undefined;
  /** Stored versions of events by identity: lets collectors reuse expensive data (code statistics). */
  known?: (
    refs: Array<{ id: string; occurredAt: string }>,
  ) => Promise<Map<string, NormalizedEvent>>;
}

export interface CollectResult {
  events: NormalizedEvent[];
  /** Event IDs observed upstream but intentionally not re-emitted (e.g. richer `repo:` record kept). */
  observedIds?: string[];
  /** Events known to be gone upstream (only trusted when the whole window was enumerated). */
  remove: Array<{ id: string; occurredAt: string }>;
  /** Next page, or null when the window is exhausted. */
  cursor: string | null;
  gaps: Gap[];
  /** True when the collector stopped mid-page due to budget exhaustion after making partial progress. */
  pausedByBudget?: boolean;
}

export interface Collector {
  /** Stable checkpoint name. */
  name: string;
  kind: SourceId;
  /** Event kinds this collector owns (reconciliation only removes within these). */
  kinds: readonly EventKind[];
  /** Optional source-id filter (e.g. `repo:` vs `account:`) when multiple collectors share a `SourceId`. */
  appliesTo?: (sourceId: string) => boolean;
  /** Whether absence in a complete enumeration proves upstream deletion (false for Search collectors). */
  authoritativeDelete?: boolean;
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
