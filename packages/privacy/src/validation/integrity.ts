import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Deterministic JSON: sorted keys, `undefined` dropped. */
export function canonicalJson(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v as Record<string, unknown>)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, x]) => [k, sort(x)]),
          )
        : v;
  return JSON.stringify(sort(value));
}

/** Integrity only: detects change of content. It proves neither origin nor authorization. */
export const canonicalDigest = (value: unknown): string =>
  createHash('sha256').update(canonicalJson(value)).digest('hex');

/**
 * Provenance seal: HMAC-SHA256 of the digest under a key that exists only inside the trusted
 * operational boundary (the job that publishes). Without the key a seal cannot be produced or
 * checked; a bare hash supplied by a caller is never accepted as proof.
 */
export function sealDigest(digest: string, key: string): string {
  if (key.length < 32) throw new RangeError('seal key too short (min 32 characters)');
  return createHmac('sha256', key).update(`byetevinn.approved.v1:${digest}`).digest('hex');
}

export function verifySeal(digest: string, mac: string, key: string): boolean {
  if (!/^[0-9a-f]{64}$/.test(mac) || key.length < 32) return false;
  const expected = Buffer.from(sealDigest(digest, key), 'hex');
  return timingSafeEqual(expected, Buffer.from(mac, 'hex'));
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}
