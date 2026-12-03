import { describe, expect, it } from 'vitest';
import {
  budgetedTransport,
  createBudget,
  createGithubClient,
  GithubError,
  type Transport,
} from '../../index.js';
import { z } from 'zod';

const ok = (data: unknown = {}, headers: Record<string, string> = {}) => ({
  status: 200,
  headers,
  data,
});
const count = (
  res: (
    n: number,
  ) => ReturnType<typeof ok> | { status: number; headers: Record<string, string>; data: null },
) => {
  const calls = { n: 0 };
  const t: Transport = async () => res(++calls.n);
  return { t, calls };
};
const retry = { maxAttempts: 4, baseDelayMs: 1, maxDelayMs: 1 };
const env = { sleep: async () => {}, random: () => 0, now: () => 0 };

describe('budgeted transport', () => {
  it('never lets a request out beyond the limit and reports exhaustion as a typed error', async () => {
    const { t, calls } = count(() => ok([]));
    const b = createBudget({ rest: 2, graphql: 0 });
    const client = createGithubClient({ transport: budgetedTransport(t, b), retry, env });
    await client.rest('/x', undefined, z.array(z.unknown()));
    await client.rest('/x', undefined, z.array(z.unknown()));
    const err = await client.rest('/x', undefined, z.array(z.unknown())).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect((err as GithubError).kind).toBe('budget-exhausted');
    expect(calls.n).toBe(2);
  });
  it('counts automatic retries as spent requests and stops retrying when the budget ends', async () => {
    const { t, calls } = count(() => ({ status: 502, headers: {}, data: null }));
    const b = createBudget({ rest: 3, graphql: 0 });
    const client = createGithubClient({ transport: budgetedTransport(t, b), retry, env });
    const err = await client.rest('/x', undefined, z.unknown()).catch((e: unknown) => e);
    expect(calls.n).toBe(3); // 4 attempts allowed by retry policy, budget allows 3
    expect((err as GithubError).kind).toBe('budget-exhausted');
    expect(b.spent().rest).toBe(3);
  });
  it('meters REST and GraphQL separately and charges the real GraphQL cost', async () => {
    const { t } = count(() => ok({ data: { x: 1, rateLimit: { cost: 5 } } }));
    const b = createBudget({ rest: 10, graphql: 6 });
    const client = createGithubClient({ transport: budgetedTransport(t, b), retry, env });
    await client.graphql('q', {}, z.object({ x: z.number() }));
    expect(b.spent()).toEqual({ rest: 0, graphql: 5 });
    await client.graphql('q', {}, z.object({ x: z.number() }));
    expect(b.spent().graphql).toBe(10); // overdrawn by the real cost, so nothing else may start
    const err = await client.graphql('q', {}, z.object({ x: z.number() })).catch((e: unknown) => e);
    expect((err as GithubError).kind).toBe('budget-exhausted');
    expect(b.restRemaining()).toBe(10); // REST room is unaffected
  });
  it('halts on the primary rate limit and validates parameters', async () => {
    const { t, calls } = count(() => ok([], { 'x-ratelimit-remaining': '0' }));
    const b = createBudget(100);
    const client = createGithubClient({ transport: budgetedTransport(t, b), retry, env });
    await client.rest('/x', undefined, z.array(z.unknown()));
    await expect(client.rest('/x', undefined, z.array(z.unknown()))).rejects.toBeInstanceOf(
      GithubError,
    );
    expect(calls.n).toBe(1);
    for (const bad of [-1, 1.5, Number.NaN]) expect(() => createBudget(bad)).toThrow(RangeError);
  });
});
