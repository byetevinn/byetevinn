import { z } from 'zod';
import { createMemoryEtagStore, etagKey, type EtagStore } from './etag.js';
import { GithubError, toGithubError } from '../diagnostics/errors.js';
import { createLimiter } from './limiter.js';
import { DEFAULT_RETRY, withRetry, type RetryEnv, type RetryOptions } from './retry.js';
import { createTelemetry, resourceOf } from '../diagnostics/telemetry.js';
import type {
  Telemetry,
  Transport,
  TransportRequest,
  TransportResponse,
} from '../transport/types.js';

export interface ClientOptions {
  transport: Transport;
  retry?: RetryOptions;
  maxConcurrency?: number;
  timeoutMs?: number;
  etagStore?: EtagStore;
  env?: Partial<RetryEnv>;
}

export interface CallOptions {
  signal?: AbortSignal | undefined;
}

export interface RestResult<T> {
  data: T;
  headers: Record<string, string>;
  notModified: boolean;
}

export interface GithubClient {
  rest<T>(
    url: string,
    params: Record<string, unknown> | undefined,
    schema: z.ZodType<T>,
    opts?: CallOptions,
  ): Promise<RestResult<T>>;
  graphql<T>(
    query: string,
    variables: Record<string, unknown>,
    schema: z.ZodType<T>,
    opts?: CallOptions & { allowPartial?: boolean; estimatedCost?: number },
  ): Promise<T>;
  telemetry(): Telemetry;
}

type Verify = (res: TransportResponse) => void;

const graphqlRateLimited: Verify = (res) => {
  const errors = (res.data as { errors?: Array<{ type?: string }> } | null)?.errors;
  if (errors?.some((e) => e.type === 'RATE_LIMITED'))
    throw new GithubError('rate-limited', res.status, 'GraphQL rate limited', {});
};

const num = (v: string | undefined): number | undefined =>
  v === undefined ? undefined : Number(v);

export function createGithubClient(options: ClientOptions): GithubClient {
  const tel = createTelemetry();
  const limit = createLimiter(options.maxConcurrency ?? 4);
  const retry = options.retry ?? DEFAULT_RETRY;
  const env: RetryEnv = {
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    random: Math.random,
    now: Date.now,
    ...options.env,
  };
  const store = options.etagStore ?? createMemoryEtagStore([], { now: env.now });

  async function attempt(
    req: TransportRequest,
    signal?: AbortSignal,
    verify?: Verify,
  ): Promise<TransportResponse> {
    const timeout = AbortSignal.timeout(options.timeoutMs ?? 30_000);
    const merged = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const started = env.now();
    const resKind = resourceOf(req.url);
    tel.value.requests++;
    tel.value.byResource[resKind].requests++;
    try {
      const res = await options.transport({ ...req, signal: merged });
      const actualKind = resourceOf(req.url, res.headers);
      const rTel = tel.value.byResource[actualKind];
      const remaining = num(res.headers['x-ratelimit-remaining']);
      const limitVal = num(res.headers['x-ratelimit-limit']);
      const resetVal = num(res.headers['x-ratelimit-reset']);
      if (remaining !== undefined) {
        tel.value.rateRemaining = remaining;
        rTel.remaining = remaining;
      }
      if (limitVal !== undefined) rTel.limit = limitVal;
      if (resetVal !== undefined) rTel.resetEpochSec = resetVal;
      const cl = num(res.headers['content-length']);
      if (cl !== undefined) tel.value.bytes += cl;
      else if (res.status !== 304 && res.data !== null && res.data !== undefined) {
        tel.value.bytes += Buffer.byteLength(JSON.stringify(res.data));
      }
      if (res.status >= 400) throw toGithubError(res.status, res.headers, res.data);
      verify?.(res);
      return res;
    } catch (e) {
      tel.value.failures++;
      tel.value.byResource[resKind].failures++;
      if (e instanceof GithubError) throw e;
      if (signal?.aborted) throw new GithubError('aborted', null, 'GitHub request aborted');
      if (timeout.aborted) throw new GithubError('timeout', null, 'GitHub request timed out');
      throw new GithubError('unknown', null, 'GitHub request failed: transport error');
    } finally {
      tel.value.durationMs += env.now() - started;
    }
  }

  const send = (
    req: TransportRequest,
    signal?: AbortSignal,
    verify?: Verify,
  ): Promise<TransportResponse> =>
    limit(() =>
      withRetry(
        () => attempt(req, signal, verify),
        retry,
        {
          ...env,
          onRetry: () => {
            tel.value.retries++;
            tel.value.byResource[resourceOf(req.url)].retries++;
          },
        },
        (e) => e.hints,
        signal,
      ),
    );

  return {
    async rest(url, params, schema, opts) {
      const key = etagKey(url, params);
      const cached = store.get(key);
      const headers = cached ? { 'if-none-match': cached.etag } : undefined;
      const res = await send(
        {
          method: 'GET',
          url,
          ...(params && { params }),
          ...(headers && { headers }),
          signal: opts?.signal,
        },
        opts?.signal,
      );
      if (res.status === 304 && cached) {
        tel.value.notModified++;
        tel.value.byResource[resourceOf(url, res.headers)].notModified++;
        const fromCache = schema.safeParse(cached.data);
        if (!fromCache.success) {
          store.delete?.(key);
          throw new GithubError('invalid-response', 304, 'Unexpected cached response shape');
        }
        return { data: fromCache.data, headers: res.headers, notModified: true };
      }
      const parsed = schema.safeParse(res.data);
      if (!parsed.success)
        throw new GithubError('invalid-response', res.status, 'Unexpected response shape');
      const etag = res.headers['etag'];
      if (etag) store.set(key, { etag, data: parsed.data });
      return { data: parsed.data, headers: res.headers, notModified: false };
    },
    async graphql(query, variables, schema, opts) {
      const res = await send(
        {
          method: 'POST',
          url: '/graphql',
          params: { query, variables },
          signal: opts?.signal,
          estimatedCost: opts?.estimatedCost,
        },
        opts?.signal,
        graphqlRateLimited,
      );
      const body = z
        .object({
          data: z.unknown().nullish(),
          errors: z.array(z.object({ type: z.string().optional() })).optional(),
        })
        .safeParse(res.data);
      if (!body.success)
        throw new GithubError('invalid-response', res.status, 'Unexpected GraphQL envelope');
      const errors = body.data.errors ?? [];
      if (errors.length > 0 && !(opts?.allowPartial && body.data.data))
        throw new GithubError('partial', res.status, `GraphQL returned ${errors.length} error(s)`);
      const parsed = schema.safeParse(body.data.data);
      if (!parsed.success)
        throw new GithubError('invalid-response', res.status, 'Unexpected GraphQL data shape');
      const cost = (body.data.data as { rateLimit?: { cost?: number } } | null)?.rateLimit?.cost;
      if (typeof cost === 'number') tel.value.graphqlCost += cost;
      return parsed.data;
    },
    telemetry: tel.snapshot,
  };
}
