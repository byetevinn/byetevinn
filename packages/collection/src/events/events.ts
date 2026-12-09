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
  'pr.reopened.by-me',
  'issue.created',
  'issue.closed.authored',
  'issue.closed.by-me',
  'issue.reopened.by-me',
  'review.submitted',
  'commit.authored',
  'contribution.official',
] as const;

export type EventKind = (typeof EVENT_KINDS)[number];

export const SOURCE_CLASSES = [
  'own-personal',
  'org-authorized',
  'third-party-public',
  'third-party',
  'unknown',
] as const;

export type SourceClass = (typeof SOURCE_CLASSES)[number];

export const EventSchema = z
  .object({
    /** Stable id: `${kind}:${sourceId}:${nativeId}`. Idempotent merges key on this. */
    id: z.string(),
    kind: z.enum(EVENT_KINDS),
    /** UTC ISO timestamp of the real occurrence. */
    occurredAt: z.iso.datetime(),
    /** Private source key (hash/ref); never published. */
    sourceId: z.string(),
    /** Incremental classification for account-search events (private state only; never published). */
    sourceClass: z.enum(SOURCE_CLASSES).optional(),
    /** Opaque non-identifying provenance hash for granular org/source revocation (private state only). */
    sourceRef: z.string().optional(),
    /** Last update seen upstream; newer wins on merge. */
    updatedAt: z.iso.datetime(),
    /** Official calendar day (`YYYY-MM-DD`, GitHub's own semantics); only `contribution.official`. */
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    /** Official contributions on `day`; only `contribution.official`. */
    count: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    /** On `pr.created`: merge time once merged. Keeps the merge-rate cohort local to the creation day. */
    mergedAt: z.iso.datetime().optional(),
    /** Seconds from creation to merge, only on merge events. */
    cycleSeconds: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
    /** Line statistics of a commit: raw and after generated-file exclusions (methodology filters). */
    code: z
      .object({
        rawAdded: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        rawRemoved: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        adjAdded: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        adjRemoved: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
        /** Version of the generated-file exclusion rules used for `adj*`. */
        filterVersion: z.string().max(16).optional(),
        /** Technical revision hash of the exclusion rules within `filterVersion`. */
        filterRevision: z.string().max(16).optional(),
        /** Methodology the statistics were computed under (cache validity). */
        methodologyVersion: z.string().max(32).optional(),
        /** Adjusted changed lines (added + removed) per detected language; keys are catalog names. */
        languages: z
          .record(z.string().max(32), z.number().int().min(0).max(Number.MAX_SAFE_INTEGER))
          .optional(),
        /** Adjusted changed lines of files without a determinable language. */
        unclassifiedLines: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
      })
      .strict()
      .refine(
        (c) => c.adjAdded <= c.rawAdded && c.adjRemoved <= c.rawRemoved,
        'adjusted_exceeds_raw',
      )
      .optional(),
  })
  .strict();

export type NormalizedEvent = z.infer<typeof EventSchema>;

export function eventId(kind: EventKind, sourceId: string, nativeId: string | number): string {
  return `${kind}:${sourceId}:${nativeId}`;
}
