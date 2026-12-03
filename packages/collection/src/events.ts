import { z } from 'zod';

/**
 * Normalized events live ONLY in private state (never published). Each kind answers one
 * question, so categories are never summed as if independent:
 * - authorship and action are different kinds (e.g. pr.merged.authored vs pr.merged.by-me).
 */
export const EVENT_KINDS = [
  'pr.created',
  'pr.merged.authored',
  'pr.merged.by-me',
  'pr.closed-unmerged.authored',
  'issue.created',
  'issue.closed.authored',
  'issue.closed.by-me',
  'issue.reopened.by-me',
  'review.submitted',
  'commit.authored',
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

export const EventSchema = z
  .object({
    /** Stable id: `${kind}:${sourceId}:${nativeId}`. Idempotent merges key on this. */
    id: z.string(),
    kind: z.enum(EVENT_KINDS),
    /** UTC ISO timestamp of the real occurrence. */
    occurredAt: z.iso.datetime(),
    /** Private source key (hash/ref); never published. */
    sourceId: z.string(),
    /** Last update seen upstream; newer wins on merge. */
    updatedAt: z.iso.datetime(),
  })
  .strict();

export type NormalizedEvent = z.infer<typeof EventSchema>;

export function eventId(kind: EventKind, sourceId: string, nativeId: string | number): string {
  return `${kind}:${sourceId}:${nativeId}`;
}
