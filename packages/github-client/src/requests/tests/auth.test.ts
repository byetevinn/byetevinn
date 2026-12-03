import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createGithubClient,
  paginate,
  type Transport,
  type TransportResponse,
} from '../../index.js';

const schema = z.object({ n: z.number() });
const env = { sleep: async () => {}, random: () => 0, now: () => 0 };
const res = (
  status: number,
  data: unknown = null,
  headers: Record<string, string> = {},
): TransportResponse => ({
  status,
  headers,
  data,
});

function sequence(items: TransportResponse[]): { transport: Transport; calls: () => number } {
  let i = 0;
  return {
    transport: async () => items[Math.min(i++, items.length - 1)]!,
    calls: () => i,
  };
}

describe('credential scenarios (#7)', () => {
  it('insufficient permissions: 403 without rate-limit headers is forbidden and not retried', async () => {
    const s = sequence([res(403, { message: 'Resource not accessible by integration' })]);
    const c = createGithubClient({ transport: s.transport, env });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({
      kind: 'forbidden',
      status: 403,
    });
    expect(s.calls()).toBe(1);
  });

  it('expired or invalid token: 401 is unauthorized and not retried', async () => {
    const s = sequence([res(401)]);
    const c = createGithubClient({ transport: s.transport, env });
    await expect(c.rest('/x', undefined, schema)).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(s.calls()).toBe(1);
  });

  it('revocation mid-run: pagination fails loudly instead of returning a truncated list', async () => {
    const page1 = Array.from({ length: 100 }, () => ({ n: 1 }));
    const s = sequence([res(200, page1), res(401)]);
    const c = createGithubClient({ transport: s.transport, env });
    await expect(paginate(c, '/x', {}, schema)).rejects.toMatchObject({ kind: 'unauthorized' });
  });

  it('GraphQL FORBIDDEN on a field surfaces as a partial error (never silently zero)', async () => {
    const body = { data: null, errors: [{ type: 'FORBIDDEN' }] };
    const c = createGithubClient({ transport: sequence([res(200, body)]).transport, env });
    await expect(c.graphql('q', {}, z.object({}))).rejects.toMatchObject({ kind: 'partial' });
  });

  it('errors never carry the Authorization header or token-like text', async () => {
    const token = 'ghp_' + 'k'.repeat(36);
    const t: Transport = async (req) => {
      void req;
      return res(401, { message: `Bad credentials ${token}` }, { authorization: `token ${token}` });
    };
    const err = await createGithubClient({ transport: t, env })
      .rest('/x', undefined, schema)
      .catch((e: unknown) => e);
    expect(JSON.stringify(err) + String(err) + String((err as Error).stack)).not.toContain(token);
  });
});
