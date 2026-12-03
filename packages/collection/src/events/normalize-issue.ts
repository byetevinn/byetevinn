import { z } from 'zod';
import { eventId, type NormalizedEvent } from './events.js';
import { isExcludedActor, isMe, type Identity } from '../identity/identity.js';

const Actor = z.object({ login: z.string() }).nullable();

const TimelineItem = z.object({
  type: z.enum(['closed', 'reopened']),
  createdAt: z.iso.datetime(),
  actor: Actor,
  /** Stable id of the timeline event. */
  id: z.number(),
});

/** Subset of an issue with its closed/reopened timeline. */
export const IssueNodeSchema = z.object({
  databaseId: z.number(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  author: Actor,
  timeline: z.array(TimelineItem),
});
export type IssueNode = z.infer<typeof IssueNodeSchema>;

export function normalizeIssue(
  node: IssueNode,
  sourceId: string,
  who: Identity,
): NormalizedEvent[] {
  if (isExcludedActor(who, node.author?.login)) return [];
  const authorIsMe = isMe(who, node.author?.login);
  const base = { sourceId, updatedAt: node.updatedAt };
  const events: NormalizedEvent[] = [];
  if (authorIsMe) {
    events.push({
      ...base,
      id: eventId('issue.created', sourceId, node.databaseId),
      kind: 'issue.created',
      occurredAt: node.createdAt,
    });
  }
  for (const t of node.timeline) {
    const byMe = isMe(who, t.actor?.login);
    if (t.type === 'closed' && authorIsMe) {
      events.push({
        ...base,
        id: eventId('issue.closed.authored', sourceId, t.id),
        kind: 'issue.closed.authored',
        occurredAt: t.createdAt,
        // Resolution time of the issue I authored (creation to this closing event).
        cycleSeconds: Math.max(
          0,
          Math.round((Date.parse(t.createdAt) - Date.parse(node.createdAt)) / 1000),
        ),
      });
    }
    if (t.type === 'closed' && byMe) {
      events.push({
        ...base,
        id: eventId('issue.closed.by-me', sourceId, t.id),
        kind: 'issue.closed.by-me',
        occurredAt: t.createdAt,
      });
    }
    if (t.type === 'reopened' && byMe) {
      events.push({
        ...base,
        id: eventId('issue.reopened.by-me', sourceId, t.id),
        kind: 'issue.reopened.by-me',
        occurredAt: t.createdAt,
      });
    }
  }
  return events;
}
