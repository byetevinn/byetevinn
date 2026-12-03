export {
  createGithubClient,
  type GithubClient,
  type ClientOptions,
  type RestResult,
} from './client.js';
export { GithubError, type GithubErrorKind } from './errors.js';
export { paginate } from './paginate.js';
export {
  searchPartitioned,
  SearchInterruptedError,
  SEARCH_CAP,
  type CoverageGap,
  type GapReason,
  type SearchResult,
  type SearchOptions,
  type DayRange,
} from './search.js';
export { splitTimeRange, type TimeRange } from './search-range.js';
export { createOctokitTransport } from './octokit-transport.js';
export { createMemoryEtagStore, type EtagStore } from './etag.js';
export type { Transport, TransportRequest, TransportResponse, Telemetry } from './types.js';
export { createBudget, budgetedTransport, type Budget } from './budget.js';
