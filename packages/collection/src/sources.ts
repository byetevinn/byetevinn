import { z } from 'zod';
import { paginate, type GithubClient } from '@byetevinn/github-client';

export const RepoSchema = z.object({
  id: z.number(),
  fork: z.boolean(),
  archived: z.boolean(),
  disabled: z.boolean().optional(),
  owner: z.object({ type: z.string() }),
});

/** Internal (private-state) description of an accessible source. Never published. */
export interface Source {
  key: string;
  ownerKind: 'personal' | 'organization';
  fork: boolean;
  archived: boolean;
  disabled: boolean;
}

export interface Allowlist {
  /** Source keys authorized for collection. */
  collect: ReadonlySet<string>;
  /** Source keys whose aggregates may be disclosed. Must be a subset of `collect` in practice. */
  disclose: ReadonlySet<string>;
  includeForks: boolean;
}

export type SourceDecision =
  | { collect: false; publish: false; reason: 'not-allowlisted' | 'fork' | 'disabled' | 'revoked' }
  | { collect: true; publish: boolean; reason: 'allowed' | 'archived-frozen' };

export async function discoverSources(client: GithubClient): Promise<Source[]> {
  const repos = await paginate(
    client,
    '/user/repos',
    { affiliation: 'owner,collaborator,organization_member' },
    RepoSchema,
  );
  const unique = new Map<string, Source>();
  for (const r of repos) {
    unique.set(`repo:${r.id}`, {
      key: `repo:${r.id}`,
      ownerKind: r.owner.type === 'Organization' ? 'organization' : 'personal',
      fork: r.fork,
      archived: r.archived,
      disabled: r.disabled ?? false,
    });
  }
  return [...unique.values()];
}

export function decideSource(source: Source, allow: Allowlist): SourceDecision {
  if (!allow.collect.has(source.key))
    return { collect: false, publish: false, reason: 'not-allowlisted' };
  if (source.disabled) return { collect: false, publish: false, reason: 'disabled' };
  if (source.fork && !allow.includeForks) return { collect: false, publish: false, reason: 'fork' };
  const publish = allow.disclose.has(source.key);
  return source.archived
    ? { collect: true, publish, reason: 'archived-frozen' }
    : { collect: true, publish, reason: 'allowed' };
}

export interface SourceReport {
  /** Newly visible sources: never collected or published until explicitly allowlisted. */
  pendingReview: string[];
  /** Allowlisted sources no longer visible (revoked, deleted or inaccessible). */
  revoked: string[];
}

export function diffSources(discovered: Source[], allow: Allowlist): SourceReport {
  const seen = new Set(discovered.map((s) => s.key));
  return {
    pendingReview: discovered.filter((s) => !allow.collect.has(s.key)).map((s) => s.key),
    revoked: [...allow.collect].filter((k) => !seen.has(k)),
  };
}
