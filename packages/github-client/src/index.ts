export {
  createGithubClient,
  type GithubClient,
  type ClientOptions,
  type RestResult,
} from './requests/client.js';
export { GithubError, type GithubErrorKind } from './diagnostics/errors.js';
export { paginate } from './pagination/paginate.js';
export {
  searchPartitioned,
  SearchInterruptedError,
  SEARCH_CAP,
  type CoverageGap,
  type GapReason,
  type SearchResult,
  type SearchOptions,
  type DayRange,
} from './pagination/search.js';
export { splitTimeRange, type TimeRange } from './pagination/search-range.js';
export { createOctokitTransport } from './transport/octokit-transport.js';
export {
  createMemoryEtagStore,
  type EtagEntry,
  type EtagStore,
  type MemoryEtagStoreOptions,
} from './requests/etag.js';
export type {
  Transport,
  TransportRequest,
  TransportResponse,
  Telemetry,
  ResourceKind,
  ResourceTelemetry,
} from './transport/types.js';
export { createBudget, budgetedTransport, type Budget } from './requests/budget.js';
