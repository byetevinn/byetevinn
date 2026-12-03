import { z } from 'zod';
import type { RunReport } from './pipeline.js';

/** Codes are machine labels (`gap`, `publication-blocked:state:...`): never free text or names. */
const SafeCode = z.string().regex(/^[a-z0-9][a-z0-9:_.-]{0,79}$/);

/**
 * Sanitized operational record of one run (for job logs and alerts). Carries counts, durations and
 * allowlisted codes only: no source names, identities, paths, payloads or error messages. A run
 * identifier supplied by the caller (e.g. the workflow run id) ties it to the job.
 */
export const OpsRecordSchema = z
  .object({
    runId: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    mode: z.enum(['sync', 'backfill', 'reconcile']),
    dryRun: z.boolean(),
    durationMs: z.number().int().min(0),
    /** REST + GraphQL requests consumed by the shared budget. */
    requests: z.number().int().min(0),
    changes: z
      .object({
        added: z.number().int().min(0),
        updated: z.number().int().min(0),
        removed: z.number().int().min(0),
      })
      .strict(),
    gaps: z.number().int().min(0),
    finalState: z.enum(['complete', 'partial', 'blocked', 'error']),
    publication: z.enum(['none', 'status-only', 'content', 'authorization', 'not-published']),
    codes: z.array(SafeCode).max(40),
    blocked: SafeCode.nullable(),
  })
  .strict();
export type OpsRecord = z.infer<typeof OpsRecordSchema>;

const STATE = ['complete', 'error', 'partial', 'blocked'] as const;

export function buildOpsRecord(r: RunReport, runId: string, durationMs: number): OpsRecord {
  const keep = (xs: readonly string[]): string[] => xs.filter((x) => SafeCode.safeParse(x).success);
  const change = r.publish?.change;
  const publication: OpsRecord['publication'] = !r.publish
    ? 'not-published'
    : change === 'none'
      ? 'none'
      : change === 'status-only'
        ? 'status-only'
        : change === 'authorization'
          ? 'authorization'
          : 'content';
  return OpsRecordSchema.parse({
    runId,
    mode: r.mode,
    dryRun: r.dryRun,
    durationMs: Math.max(0, Math.round(durationMs)),
    requests: r.requests,
    changes: r.changes,
    gaps: r.gaps,
    finalState: STATE[r.exitCode === 0 ? 0 : r.exitCode === 1 ? 1 : r.exitCode === 2 ? 2 : 3],
    publication,
    codes: keep(r.codes),
    blocked: r.blocked && SafeCode.safeParse(r.blocked).success ? r.blocked : null,
  });
}
