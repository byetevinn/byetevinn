export {
  createGithubClient,
  type GithubClient,
  type ClientOptions,
  type RestResult,
} from './client.js';
export { GithubError, type GithubErrorKind } from './errors.js';
export { paginate } from './paginate.js';
export { searchPartitioned, splitRange, SEARCH_CAP, type DayRange } from './search.js';
export { createOctokitTransport } from './octokit-transport.js';
export { createMemoryEtagStore, type EtagStore } from './etag.js';
export type { Transport, TransportRequest, TransportResponse, Telemetry } from './types.js';
