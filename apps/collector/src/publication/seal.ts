import { canonicalDigest, sealDigest, verifySeal } from '@byetevinn/privacy';
import { canonical, commitFiles, type StateFs } from '@byetevinn/storage';
import { APPROVED, SEAL } from './state.js';

/** Minimum seal key length (kept in sync with `sealDigest`). */
export const SEAL_KEY_MIN = 32;

export type SealKeyResult = { key: string | undefined } | { blocked: 'seal-key-invalid' };

/** Validates the key without ever echoing it: absent is allowed here, a short key never is. */
export function readSealKey(env: NodeJS.ProcessEnv): SealKeyResult {
  const key = env['BYETEVINN_SEAL_KEY'];
  if (key === undefined || key === '') return { key: undefined };
  return key.length >= SEAL_KEY_MIN ? { key } : { blocked: 'seal-key-invalid' };
}

/**
 * A seal binds the STORED snapshot to a key. After a no-change run, a key rotation or a missing /
 * foreign seal would leave the publisher unable to verify the current snapshot: the seal is
 * regenerated (the stored file was already checked against its marker by `readPrevious`).
 */
export async function ensureSeal(fs: StateFs, key: string): Promise<'valid' | 'resealed'> {
  const raw = await fs.read(APPROVED);
  if (raw === null) return 'valid';
  const digest = canonicalDigest(JSON.parse(raw));
  const sealRaw = await fs.read(SEAL);
  if (sealRaw !== null) {
    try {
      const s = JSON.parse(sealRaw) as { digest?: unknown; mac?: unknown };
      if (s.digest === digest && typeof s.mac === 'string' && verifySeal(digest, s.mac, key))
        return 'valid';
    } catch {
      // unreadable seal: replaced below
    }
  }
  await commitFiles(fs, [[SEAL, canonical({ digest, mac: sealDigest(digest, key) })]]);
  return 'resealed';
}
