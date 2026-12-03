import { GithubError } from '../diagnostics/errors.js';
import type { Transport, TransportResponse } from '../transport/types.js';

/**
 * One shared meter per credential and run. REST calls cost 1 each; GraphQL is metered in points
 * (a conservative reservation is taken before the call and reconciled with `rateLimit.cost`
 * afterwards). Because upstream GraphQL cost is only returned after execution when a query's
 * cost is dynamic, pre-execution reservation is conservative rather than a hard upstream cap.
 * Every transport call counts, retries included.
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
  /** Reconciles a prior reservation against actual consumed cost (refunding unused or charging overage). */
  reconcile(kind: 'rest' | 'graphql', reserved: number, actual: number): void;
  /** Blocks every further call (primary rate limit reached). */
  halt(): void;
  spent(): { rest: number; graphql: number };
}

function assertNonNegInt(n: number, label: string): void {
  if (!Number.isInteger(n) || n < 0) throw new RangeError(`Invalid ${label}`);
}

/**
 * `createBudget(n)`: one shared total for both kinds. `createBudget({ rest, graphql })`: independent
 * limits (REST calls and GraphQL points).
 */
export function createBudget(limits: number | { rest: number; graphql: number }): Budget {
  const shared = typeof limits === 'number' ? limits : null;
  const lim = typeof limits === 'number' ? { rest: limits, graphql: limits } : limits;
  assertNonNegInt(lim.rest, 'budget');
  assertNonNegInt(lim.graphql, 'budget');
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
    spend: (n) => {
      assertNonNegInt(n, 'spend');
      used.rest += n;
    },
    take(kind, n = 1) {
      assertNonNegInt(n, 'reservation');
      if (halted || n > left(kind)) return false;
      used[kind] += n;
      return true;
    },
    charge: (kind, n) => {
      assertNonNegInt(n, 'charge');
      used[kind] += n;
    },
    reconcile(kind, reserved, actual) {
      assertNonNegInt(reserved, 'reserved');
      assertNonNegInt(actual, 'actual');
      used[kind] = Math.max(0, used[kind] + actual - reserved);
    },
    halt: () => void (halted = true),
    spent: () => ({ ...used }),
  };
}

const graphqlRate = (res: TransportResponse): { cost: number | null; remaining: number | null } => {
  const rl = (res.data as { data?: { rateLimit?: { cost?: unknown; remaining?: unknown } } } | null)
    ?.data?.rateLimit;
  const cost =
    typeof rl?.cost === 'number' && Number.isFinite(rl.cost) && rl.cost >= 0 ? rl.cost : null;
  const remaining =
    typeof rl?.remaining === 'number' && Number.isFinite(rl.remaining) && rl.remaining >= 0
      ? rl.remaining
      : null;
  return { cost, remaining };
};

/**
 * Enforces the budget at the lowest level: no request leaves the process without a reservation, so
 * discovery, languages, official calendar, commit details, retries and any future collector are all
 * covered. Reaching the primary rate limit (`x-ratelimit-remaining: 0` or `rateLimit.remaining: 0`)
 * halts the budget.
 */
export function budgetedTransport(
  inner: Transport,
  budget: Budget,
  opts: { defaultGraphqlReserve?: number } = {},
): Transport {
  const defaultReserve = opts.defaultGraphqlReserve ?? 1;
  assertNonNegInt(defaultReserve, 'defaultGraphqlReserve');
  if (defaultReserve < 1) throw new RangeError('defaultGraphqlReserve must be >= 1');
  return async (req) => {
    const kind = req.url === '/graphql' ? 'graphql' : 'rest';
    const reserve = kind === 'graphql' ? (req.estimatedCost ?? defaultReserve) : 1;
    assertNonNegInt(reserve, 'estimatedCost');
    if (reserve < 1) throw new RangeError('estimatedCost must be >= 1');
    if (!budget.take(kind, reserve))
      throw new GithubError('budget-exhausted', null, 'Request budget exhausted');
    const res = await inner(req);
    if (kind === 'graphql') {
      const { cost, remaining } = graphqlRate(res);
      if (cost !== null) budget.reconcile('graphql', reserve, Math.ceil(cost));
      if (remaining === 0 && res.status < 400) budget.halt();
    }
    if (res.headers['x-ratelimit-remaining'] === '0' && res.status < 400) budget.halt();
    return res;
  };
}
