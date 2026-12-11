import { z } from 'zod';
import type { EventLike } from '@byetevinn/metrics';
import { canonical, StateError, type Delta, type StateFs } from '@byetevinn/storage';
import {
  isAccountSourceClassEligible,
  type SourceClassPolicy,
} from '../collectors/github/account-classify.js';

const QUARANTINE = 'indexes/source-quarantine.json';

const QuarantineSchema = z
  .object({
    refs: z.array(z.string().min(1)),
  })
  .strict();

/**
 * Reads persisted quarantined `sourceRef` hashes from private state.
 * Legitimate initial absence returns `[]`; present-but-corrupt/malformed fails closed.
 */
export async function readSourceQuarantine(fs: StateFs): Promise<string[]> {
  const raw = await fs.read(QUARANTINE);
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new StateError('STATE_CORRUPT', 'source-quarantine.json invalid');
  }
  const validated = QuarantineSchema.safeParse(parsed);
  if (!validated.success) {
    throw new StateError('STATE_CORRUPT', 'source-quarantine.json invalid');
  }
  return [...new Set(validated.data.refs)].sort();
}

/** Fail-closed filter for `account:*` and `repo:*` events in `public` aggregated mode. */
export function accountEventFilter(
  policy: SourceClassPolicy | undefined,
): ((e: EventLike) => boolean) | undefined {
  if (!policy) return undefined;
  return (e) => {
    if (e.sourceClass === 'unknown' || e.sourceClass === 'third-party') return false;
    const ref = (e as { sourceRef?: string }).sourceRef;
    if (ref && policy.quarantinedRefs?.includes(ref)) return false;
    return (
      !e.sourceId.startsWith('account:') || isAccountSourceClassEligible(e.sourceClass, policy, ref)
    );
  };
}

export async function syncSourceQuarantine(
  fs: StateFs,
  deltas: readonly Delta[],
): Promise<string[]> {
  const refs = new Set<string>(await readSourceQuarantine(fs));
  let changed = false;
  for (const d of deltas) {
    const prevRef = typeof d.before?.['sourceRef'] === 'string' ? d.before['sourceRef'] : undefined;
    const prevClass = d.before?.['sourceClass'];
    const nextClass = d.after?.['sourceClass'];
    if (prevClass === 'third-party-public' && nextClass === 'third-party' && prevRef) {
      if (!refs.has(prevRef)) {
        refs.add(prevRef);
        changed = true;
      }
    }
  }
  const sorted = [...refs].sort();
  if (changed) await fs.writeAtomic(QUARANTINE, canonical({ refs: sorted }));
  return sorted;
}
