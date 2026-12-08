import { z } from 'zod';

export const FIBONACCI_WEIGHTS = [1, 2, 3, 5, 8, 13] as const;

export const NativeStatusSchema = z.enum([
  'Backlog',
  'Todo',
  'In progress',
  'In review',
  'Done',
  'Not planned',
  'Duplicate',
]);

export const RoadmapItemSchema = z.object({
  number: z.number().int().positive(),
  title: z.string().min(1),
  type: z.enum(['Task', 'Feature', 'Bug']),
  wave: z.number().int().min(0).max(5),
  priority: z.enum(['P0', 'P1', 'P2', 'P3']),
  weight: z
    .number()
    .int()
    .refine((n) => (FIBONACCI_WEIGHTS as readonly number[]).includes(n), {
      message: 'Peso deve pertencer à escala Fibonacci (1, 2, 3, 5, 8, 13)',
    })
    .nullable(),
  includedInDenominator: z.boolean(),
  parent: z.number().int().positive().nullable(),
  nativeStatus: NativeStatusSchema,
  state: z.enum(['open', 'closed']),
  stateReason: z.enum(['completed', 'not_planned', 'duplicate', 'reopened']).nullable(),
  needsMaintainer: z.boolean(),
  blockedBy: z.array(z.number().int().positive()),
  prs: z.array(z.number().int().positive()),
});

export const BurnupSnapshotSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  observedAt: z.iso.datetime().optional(),
  totalPoints: z.number().int().nonnegative(),
  donePoints: z.number().int().nonnegative(),
  remainingPoints: z.number().int().nonnegative(),
  doneCount: z.number().int().nonnegative(),
  totalDeliveries: z.number().int().nonnegative(),
  note: z.string().min(1),
});

export const ScopeChangeSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  deltaPoints: z.number().int(),
  issues: z.array(z.number().int().positive()),
  reason: z.string().min(1),
});

export const RoadmapConfigSchema = z.object({
  schemaVersion: z.literal('2.0.0'),
  repository: z.string().min(1),
  milestone: z.string().min(1),
  releases: z
    .array(
      z.object({
        version: z.string().regex(/^v\d+\.\d+\.\d+(?:-rc\.\d+)?$/),
        milestone: z.number().int().positive(),
        title: z.string().min(1),
        issues: z.array(z.number().int().positive()).min(1),
        estimatedPoints: z.number().int().positive().optional(),
      }),
    )
    .optional(),
  historicalV1Baseline: z.object({
    percent: z.number(),
    completed: z.number().int().nonnegative(),
    total: z.number().int().positive(),
    note: z.string().min(1),
  }),
  snapshots: z.array(BurnupSnapshotSchema).min(1),
  scopeChanges: z.array(ScopeChangeSchema),
  items: z.array(RoadmapItemSchema).min(1),
});

export type RoadmapConfig = z.infer<typeof RoadmapConfigSchema>;
export type RoadmapItem = z.infer<typeof RoadmapItemSchema>;
export type BurnupSnapshot = z.infer<typeof BurnupSnapshotSchema>;
