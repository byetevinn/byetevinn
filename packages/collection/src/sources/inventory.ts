import { z } from 'zod';
import { paginate, type GithubClient } from '@byetevinn/github-client';
import type { Allowlist } from './sources.js';

const InventoryRepo = z.object({
  id: z.number(),
  full_name: z.string(),
  private: z.boolean(),
  fork: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  permissions: z
    .object({ admin: z.boolean(), push: z.boolean(), pull: z.boolean() })
    .partial()
    .optional(),
  owner: z.object({ type: z.string(), login: z.string() }),
  pushed_at: z.iso.datetime({ offset: true }).nullable().optional(),
});

/** PRIVATE inventory entry (names included): lives only in private state, never published. */
export interface InventoryEntry {
  key: string;
  fullName: string;
  ownerLogin: string;
  ownerKind: 'personal' | 'organization';
  private: boolean;
  fork: boolean;
  archived: boolean;
  disabled: boolean;
  /** Effective permission of the credential on this repository (`unknown` when the API did not say). */
  permission: 'admin' | 'write' | 'read' | 'none' | 'unknown';
  /** Last push timestamp reported by GitHub (optional; used for incremental sync gating). */
  pushedAt?: string | null;
}

export function permissionOf(
  p:
    | { admin?: boolean | undefined; push?: boolean | undefined; pull?: boolean | undefined }
    | undefined,
): InventoryEntry['permission'] {
  if (!p) return 'unknown';
  if (p.admin) return 'admin';
  if (p.push) return 'write';
  if (p.pull) return 'read';
  return 'none';
}

/**
 * Technical access is not an authorization: this only says whether collection is even possible.
 * An unknown permission is accepted for public repositories only (never assumed for private ones).
 */
export const canCollect = (e: InventoryEntry): boolean =>
  e.permission !== 'none' && (e.permission !== 'unknown' || !e.private);

/** Paginated, deduplicated and deterministically ordered inventory of accessible repositories. */
export async function discoverInventory(
  client: GithubClient,
  opts: { affiliation?: string } = {},
): Promise<InventoryEntry[]> {
  const repos = await paginate(
    client,
    '/user/repos',
    { affiliation: opts.affiliation ?? 'owner,collaborator,organization_member' },
    InventoryRepo,
  );
  const unique = new Map<string, InventoryEntry>();
  for (const r of repos) {
    unique.set(`repo:${r.id}`, {
      key: `repo:${r.id}`,
      fullName: r.full_name,
      ownerLogin: r.owner.login,
      ownerKind: r.owner.type === 'Organization' ? 'organization' : 'personal',
      private: r.private,
      fork: r.fork,
      archived: r.archived,
      disabled: r.disabled ?? false,
      permission: permissionOf(r.permissions),
      ...(r.pushed_at !== undefined && {
        pushedAt: r.pushed_at ? new Date(r.pushed_at).toISOString() : null,
      }),
    });
  }
  return [...unique.values()].sort((a, b) => a.key.localeCompare(b.key));
}

export interface InventoryDiff {
  /** Newly accessible: never collected nor published until explicitly allowlisted. */
  added: string[];
  /** No longer accessible (revoked access, deleted or transferred away): temporary or permanent is unknowable here. */
  inaccessible: string[];
  visibilityChanged: Array<{ key: string; from: 'public' | 'private'; to: 'public' | 'private' }>;
  ownerChanged: string[];
  renamed: string[];
  stateChanged: string[];
}

export function diffInventory(
  prev: readonly InventoryEntry[],
  next: readonly InventoryEntry[],
): InventoryDiff {
  const before = new Map(prev.map((e) => [e.key, e]));
  const after = new Map(next.map((e) => [e.key, e]));
  const diff: InventoryDiff = {
    added: [],
    inaccessible: [],
    visibilityChanged: [],
    ownerChanged: [],
    renamed: [],
    stateChanged: [],
  };
  for (const [key, e] of after) {
    const p = before.get(key);
    if (!p) diff.added.push(key);
    else {
      if (p.private !== e.private)
        diff.visibilityChanged.push({
          key,
          from: p.private ? 'private' : 'public',
          to: e.private ? 'private' : 'public',
        });
      if (p.ownerLogin.toLowerCase() !== e.ownerLogin.toLowerCase()) diff.ownerChanged.push(key);
      if (p.fullName !== e.fullName && p.ownerLogin.toLowerCase() === e.ownerLogin.toLowerCase())
        diff.renamed.push(key);
      if (p.archived !== e.archived || p.disabled !== e.disabled || p.fork !== e.fork)
        diff.stateChanged.push(key);
    }
  }
  for (const key of before.keys()) if (!after.has(key)) diff.inaccessible.push(key);
  return diff;
}

/** The facts a disclosure authorization was granted for. */
export interface Baseline {
  private: boolean;
  ownerLogin: string;
}

export type Disclosure =
  | { disclose: true }
  | {
      disclose: false;
      reason:
        'not-allowlisted' | 'visibility-changed' | 'owner-changed' | 'inaccessible' | 'no-baseline';
    };

/**
 * Disclosure is independent of collection and bound to the authorized facts: if the repository's
 * visibility or owner differs from the baseline it was authorized under, disclosure is suspended
 * until the maintainer re-authorizes it. Already published history cannot be recalled.
 */
export function disclosureFor(
  key: string,
  current: InventoryEntry | undefined,
  allow: Allowlist,
  baselines: ReadonlyMap<string, Baseline>,
): Disclosure {
  if (!allow.disclose.has(key)) return { disclose: false, reason: 'not-allowlisted' };
  if (!current) return { disclose: false, reason: 'inaccessible' };
  const base = baselines.get(key);
  if (!base) return { disclose: false, reason: 'no-baseline' };
  if (base.private !== current.private) return { disclose: false, reason: 'visibility-changed' };
  if (base.ownerLogin.toLowerCase() !== current.ownerLogin.toLowerCase())
    return { disclose: false, reason: 'owner-changed' };
  return { disclose: true };
}

export function effectiveDisclosure(
  allow: Allowlist,
  inventory: readonly InventoryEntry[],
  baselines: ReadonlyMap<string, Baseline>,
): { disclose: Set<string>; suspended: Array<{ key: string; reason: string }> } {
  const byKey = new Map(inventory.map((e) => [e.key, e]));
  const disclose = new Set<string>();
  const suspended: Array<{ key: string; reason: string }> = [];
  for (const key of allow.disclose) {
    const d = disclosureFor(key, byKey.get(key), allow, baselines);
    if (d.disclose) disclose.add(key);
    else suspended.push({ key, reason: d.reason });
  }
  return { disclose, suspended };
}
