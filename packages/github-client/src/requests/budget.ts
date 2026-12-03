import { GithubError } from '../diagnostics/errors.js';
import type { Transport, TransportResponse } from '../transport/types.js';

/**
 * One shared meter per credential and run. REST calls cost 1 each; GraphQL is metered in points
 * (1 reserved before the call, the real `rateLimit.cost` charged after it), so the two limits are
 * independent. Every transport call counts, retries included.
 */
export interface Budget {
  /** Remaining calls/points; > 0 while any kind still has room. */
  remaining(): number;
  restRemaining(): number;
  graphqlRemaining(): number;
  /** Logical spend for collectors that do not go through a transport (simulations). */
  spend(n: number): void;
  /** Atomically reserves `n` of a kind; false when it would exceed the limit. */
  take(kind: 'rest' | 'graphql', n?: number): boolean;
  /** Charges additional points already consumed (e.g. real GraphQL cost); may overdraw. */
  charge(kind: 'rest' | 'graphql', n: number): void;
  /** Blocks every further call (primary rate limit reached). */
  halt(): void;
  spent(): { rest: number; graphql: number };
}

/**
 * `createBudget(n)`: one shared total for both kinds. `createBudget({ rest, graphql })`: independent
 * limits (REST calls and GraphQL points).
 */
export function createBudget(limits: number | { rest: number; graphql: number }): Budget {
  const shared = typeof limits === 'number' ? limits : null;
  const lim = typeof limits === 'number' ? { rest: limits, graphql: limits } : limits;
  if (![lim.rest, lim.graphql].every((n) => Number.isInteger(n) && n >= 0))
    throw new RangeError('Invalid budget');
  const used = { rest: 0, graphql: 0 };
  let halted = false;
  const left = (k: 'rest' | 'graphql'): number =>
    halted
      ? 0
      : Math.max(0, shared === null ? lim[k] - used[k] : shared - used.rest - used.graphql);
  return {
    remaining: () => (shared === null ? left('rest') + left('graphql') : left('rest')),
    restRemaining: () => left('rest'),
    graphqlRemaining: () => left('graphql'),
    spend: (n) => void (used.rest += n),
    take(kind, n = 1) {
      if (halted || n > left(kind)) return false;
      used[kind] += n;
      return true;
    },
    charge: (kind, n) => void (used[kind] += n),
    halt: () => void (halted = true),
    spent: () => ({ ...used }),
  };
}

const costOf = (res: TransportResponse): number | null => {
  const c = (res.data as { data?: { rateLimit?: { cost?: unknown } } } | null)?.data?.rateLimit
    ?.cost;
  return typeof c === 'number' && Number.isFinite(c) && c >= 0 ? c : null;
};

/**
 * Enforces the budget at the lowest level: no request leaves the process without a reservation, so
 * discovery, languages, official calendar, commit details, retries and any future collector are all
 * covered. Reaching the primary rate limit (`x-ratelimit-remaining: 0`) halts the budget.
 */
export function budgetedTransport(inner: Transport, budget: Budget): Transport {
  return async (req) => {
    const kind = req.url === '/graphql' ? 'graphql' : 'rest';
    if (!budget.take(kind))
      throw new GithubError('budget-exhausted', null, 'Request budget exhausted');
    const res = await inner(req);
    if (kind === 'graphql') {
      const cost = costOf(res);
      if (cost !== null && cost > 1) budget.charge('graphql', cost - 1);
    }
    if (res.headers['x-ratelimit-remaining'] === '0' && res.status < 400) budget.halt();
    return res;
  };
}
