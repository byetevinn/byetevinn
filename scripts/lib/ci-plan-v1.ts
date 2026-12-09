import { createHash } from 'node:crypto';
import type { CiProfile, E2eSuite, LegacyCiMode } from './ci-plan.ts';

export interface ClassificationPlanV1 {
  schemaVersion: '1.0.0';
  repository: string;
  eventName: string;
  profile: CiProfile;
  legacyMode: LegacyCiMode;
  reason: string;
  baseSha: string | null;
  headSha: string | null;
  changedPaths: string[];
  affectedWorkspaces: string[];
  buildOrderWorkspaces: string[];
  nodeMatrix: number[];
  runDocsChecks: boolean;
  runRoadmapChecks: boolean;
  runAffectedChecks: boolean;
  runFullSuite: boolean;
  runNode22: boolean;
  runE2e: boolean;
  e2eSuite: E2eSuite;
  trustSurfaceTouched: boolean;
  planDigest: string;
}

export function computePlanDigestV1(plan: Omit<ClassificationPlanV1, 'planDigest'>): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: plan.schemaVersion,
        repository: plan.repository,
        eventName: plan.eventName,
        profile: plan.profile,
        baseSha: plan.baseSha,
        headSha: plan.headSha,
        changedPaths: [...plan.changedPaths],
        affectedWorkspaces: [...plan.affectedWorkspaces],
        buildOrderWorkspaces: [...plan.buildOrderWorkspaces],
        nodeMatrix: [...plan.nodeMatrix],
        runE2e: plan.runE2e,
        e2eSuite: plan.e2eSuite,
        trustSurfaceTouched: plan.trustSurfaceTouched,
      }),
    )
    .digest('hex');
}

export const V2_BOOL_KEYS = [
  'runDocsChecks',
  'runRoadmapChecks',
  'runAffectedChecks',
  'runFullSuite',
  'runNode22',
  'runE2e',
  'trustSurfaceTouched',
] as const;

export const V2_SHA_KEYS = [
  'baseSha',
  'headSha',
  'testedSha',
  'testedTreeSha',
  'policyRevision',
] as const;

export const V2_KEYS = new Set<string>([
  'schemaVersion',
  'repository',
  'eventName',
  'prNumber',
  'baseRef',
  'profile',
  'legacyMode',
  'reason',
  ...V2_SHA_KEYS,
  'changedPaths',
  'affectedWorkspaces',
  'buildOrderWorkspaces',
  'nodeMatrix',
  'requiredChecks',
  ...V2_BOOL_KEYS,
  'e2eSuite',
  'planDigest',
]);

export function verifyPlanV1(
  p: ClassificationPlanV1,
  expected: {
    repository: string;
    eventName?: string | undefined;
    headSha: string;
    baseSha: string;
  },
): { ok: true; plan: ClassificationPlanV1 } | { ok: false; reason: string } {
  if (p.repository !== expected.repository) {
    return { ok: false, reason: `plan repository mismatch (${String(p.repository)})` };
  }
  if (expected.eventName && p.eventName !== expected.eventName) {
    return { ok: false, reason: `plan eventName mismatch (${String(p.eventName)})` };
  }
  if (p.headSha !== expected.headSha || p.baseSha !== expected.baseSha) {
    return { ok: false, reason: 'plan SHA mismatch' };
  }
  const { planDigest, ...rest } = p;
  if (planDigest !== computePlanDigestV1(rest)) {
    return { ok: false, reason: 'classification plan v1 digest mismatch' };
  }
  return { ok: true, plan: p };
}
