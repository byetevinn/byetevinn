import type { EventLike } from '@byetevinn/metrics';
import { canonical, type Delta, type StateFs } from '@byetevinn/storage';
import {
  isAccountSourceClassEligible,
  type SourceClassPolicy,
} from '../collectors/github/account-classify.js';

const QUARANTINE = 'indexes/source-quarantine.json';

/** Reads persisted quarantined `sourceRef` hashes from private state (fail-closed empty on corrupt JSON). */
export async function readSourceQuarantine(fs: StateFs): Promise<string[]> {
  const raw = await fs.read(QUARANTINE);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { refs?: unknown };
    return Array.isArray(parsed?.refs)
      ? parsed.refs.filter((x): x is string => typeof x === 'string').sort()
      : [];
  } catch {
    return [];
  }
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
  const raw = await fs.read(QUARANTINE);
  let refs = new Set<string>();
  try {
    const parsed = raw ? (JSON.parse(raw) as { refs?: unknown }) : null;
    if (Array.isArray(parsed?.refs)) {
      refs = new Set(parsed.refs.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    refs = new Set();
  }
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
