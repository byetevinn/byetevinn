import { z } from 'zod';
import { eventId, type NormalizedEvent } from './events.js';
import {
  coAuthorEmails,
  isExcludedActor,
  isMe,
  isMyEmail,
  type Identity,
} from '../identity/identity.js';

export const ReviewNodeSchema = z.object({
  databaseId: z.number(),
  submittedAt: z.iso.datetime().nullable(),
  /** PENDING reviews were never submitted. DISMISSED ones were submitted and still count (documented). */
  state: z.string().optional(),
  author: z.object({ login: z.string() }).nullable(),
  pullRequestAuthor: z.object({ login: z.string() }).nullable(),
});
export type ReviewNode = z.infer<typeof ReviewNodeSchema>;

/** Only submitted reviews by me on PRs authored by someone else count. */
export function normalizeReview(
  node: ReviewNode,
  sourceId: string,
  who: Identity,
): NormalizedEvent[] {
  if (!node.submittedAt || node.state === 'PENDING' || !isMe(who, node.author?.login)) return [];
  if (isMe(who, node.pullRequestAuthor?.login)) return [];
  return [
    {
      id: eventId('review.submitted', sourceId, node.databaseId),
      kind: 'review.submitted',
      occurredAt: node.submittedAt,
      sourceId,
      updatedAt: node.submittedAt,
    },
  ];
}

export const CommitNodeSchema = z.object({
  sha: z.string(),
  message: z.string(),
  authoredAt: z.iso.datetime(),
  authorLogin: z.string().nullable(),
  authorEmail: z.string().nullable(),
  committerLogin: z.string().nullable(),
});
export type CommitNode = z.infer<typeof CommitNodeSchema>;

/**
 * Authorship wins over committer: a commit I merely committed (e.g. via web UI for someone
 * else) is not mine. Co-authored-by trailers count as authored. The id uses only the SHA so the
 * same commit seen in several branches/forks dedupes.
 */
export function normalizeCommit(
  node: CommitNode,
  sourceId: string,
  who: Identity,
): NormalizedEvent[] {
  if (isExcludedActor(who, node.authorLogin) || isExcludedActor(who, node.committerLogin))
    return [];
  const mine =
    isMe(who, node.authorLogin) ||
    isMyEmail(who, node.authorEmail) ||
    coAuthorEmails(node.message).some((e) => isMyEmail(who, e));
  if (!mine) return [];
  return [
    {
      id: eventId('commit.authored', 'global', node.sha),
      kind: 'commit.authored',
      occurredAt: node.authoredAt,
      sourceId,
      updatedAt: node.authoredAt,
    },
  ];
}
