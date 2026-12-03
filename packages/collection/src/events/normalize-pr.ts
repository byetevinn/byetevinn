import { z } from 'zod';
import { eventId, type NormalizedEvent } from './events.js';
import { isExcludedActor, isMe, type Identity } from '../identity/identity.js';

const Actor = z.object({ login: z.string() }).nullable();

/** Subset of a GraphQL PullRequest node. */
export const PrNodeSchema = z.object({
  databaseId: z.number(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  mergedAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  author: Actor,
  mergedBy: Actor,
  /** Reopening events of the PR (stable numeric id, time, actor). */
  reopened: z
    .array(z.object({ id: z.number(), createdAt: z.iso.datetime(), actor: Actor }))
    .default([]),
});
export type PrNode = z.input<typeof PrNodeSchema>;

/** Splits authorship from action; excluded automations produce no events. */
export function normalizePr(node: PrNode, sourceId: string, who: Identity): NormalizedEvent[] {
  const authorIsMe = isMe(who, node.author?.login);
  const mergedByMe = isMe(who, node.mergedBy?.login);
  const base = { sourceId, updatedAt: node.updatedAt };
  const make = (kind: Parameters<typeof eventId>[0], occurredAt: string): NormalizedEvent => ({
    ...base,
    id: eventId(kind, sourceId, node.databaseId),
    kind,
    occurredAt,
  });
  if (isExcludedActor(who, node.author?.login)) return [];
  const events: NormalizedEvent[] = [];
  if (authorIsMe) {
    const created = make('pr.created', node.createdAt);
    events.push(node.mergedAt ? { ...created, mergedAt: node.mergedAt } : created);
  }
  if (authorIsMe && node.mergedAt) {
    const cycleSeconds = Math.max(
      0,
      Math.round((Date.parse(node.mergedAt) - Date.parse(node.createdAt)) / 1000),
    );
    events.push({ ...make('pr.merged.authored', node.mergedAt), cycleSeconds });
  }
  if (mergedByMe && node.mergedAt) events.push(make('pr.merged.by-me', node.mergedAt));
  for (const r of node.reopened ?? []) {
    if (isMe(who, r.actor?.login))
      events.push({
        ...make('pr.reopened.by-me', r.createdAt),
        id: eventId('pr.reopened.by-me', sourceId, r.id),
      });
  }
  if (authorIsMe && node.closedAt && !node.mergedAt) {
    events.push(make('pr.closed-unmerged.authored', node.closedAt));
  }
  return events;
}
