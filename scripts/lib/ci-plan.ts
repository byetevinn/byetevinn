import { createHash } from 'node:crypto';

export type CiProfile = 'FAST' | 'STANDARD' | 'FULL';
export type LegacyCiMode = 'governance' | 'full';
export type E2eSuite = 'none' | 'smoke' | 'full';

export interface ClassificationPlan {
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

export function computePlanDigest(plan: Omit<ClassificationPlan, 'planDigest'>): string {
  const canonical = {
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
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function parseAndVerifyPlan(
  rawJson: string | null | undefined,
  expected: { repository: string; headSha: string; baseSha: string },
): { ok: true; plan: ClassificationPlan } | { ok: false; reason: string } {
  if (!rawJson || rawJson.trim() === '') {
    return { ok: false, reason: 'missing classification plan' };
  }
  let parsed: ClassificationPlan;
  try {
    parsed = JSON.parse(rawJson) as ClassificationPlan;
  } catch {
    return { ok: false, reason: 'malformed classification plan JSON' };
  }
  if (parsed.schemaVersion !== '1.0.0') {
    return {
      ok: false,
      reason: `unsupported plan schemaVersion (${String(parsed.schemaVersion)})`,
    };
  }
  if (parsed.repository !== expected.repository) {
    return { ok: false, reason: `plan repository mismatch (${parsed.repository})` };
  }
  if (parsed.headSha !== expected.headSha) {
    return { ok: false, reason: `plan headSha mismatch (${String(parsed.headSha)})` };
  }
  if (parsed.baseSha !== expected.baseSha) {
    return { ok: false, reason: `plan baseSha mismatch (${String(parsed.baseSha)})` };
  }
  const { planDigest, ...rest } = parsed;
  const expectedDigest = computePlanDigest(rest);
  if (planDigest !== expectedDigest) {
    return { ok: false, reason: 'classification plan digest mismatch (tampered or stale)' };
  }
  return { ok: true, plan: parsed };
}
