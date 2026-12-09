import { canonical, sha256, type StateFs } from '@byetevinn/storage';
import { z } from 'zod';

export const WITHDRAWAL_CONFIRMED = 'published/withdrawal-confirmed.json';
const INVALIDATION = 'published/invalidation.json';
const ReceiptSchema = z
  .object({
    version: z.literal(1),
    invalidationHash: z.string().regex(/^[0-9a-f]{64}$/),
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    at: z.iso.datetime(),
  })
  .strict();

/** A verified withdrawal is independent of whether a previous disclosure record exists. */
export async function hasConfirmedWithdrawal(fs: StateFs): Promise<boolean> {
  const [request, raw] = await Promise.all([fs.read(INVALIDATION), fs.read(WITHDRAWAL_CONFIRMED)]);
  if (request === null || raw === null) return false;
  try {
    const receipt = ReceiptSchema.parse(JSON.parse(raw));
    return receipt.invalidationHash === sha256(request);
  } catch {
    return false; // Missing, stale or malformed evidence never authorizes a transfer.
  }
}

/** Only the publisher may issue this receipt after verifying the remote withdrawal/absence. */
export async function withdrawalConfirmationFile(
  fs: StateFs,
  commit: string,
  at: string,
): Promise<[string, string] | null> {
  const request = await fs.read(INVALIDATION);
  if (request === null) return null;
  const receipt = ReceiptSchema.parse({
    version: 1,
    invalidationHash: sha256(request),
    commit,
    at,
  });
  return [WITHDRAWAL_CONFIRMED, canonical(receipt)];
}
