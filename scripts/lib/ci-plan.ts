import { createHash } from 'node:crypto';
import {
  computePlanDigestV1,
  V2_BOOL_KEYS,
  V2_KEYS,
  V2_SHA_KEYS,
  verifyPlanV1,
  type ClassificationPlanV1,
} from './ci-plan-v1.ts';

export type { ClassificationPlanV1 };
export { computePlanDigestV1 };
export type CiProfile = 'FAST' | 'STANDARD' | 'FULL';
export type LegacyCiMode = 'governance' | 'full';
export type E2eSuite = 'none' | 'smoke' | 'full';
export type CiEventName = 'pull_request' | 'push' | 'workflow_dispatch' | 'schedule';

export interface ClassificationPlan {
  schemaVersion: '2.0.0';
  repository: string;
  eventName: CiEventName;
  prNumber: number | null;
  baseRef: string | null;
  profile: CiProfile;
  legacyMode: LegacyCiMode;
  reason: string;
  baseSha: string | null;
  headSha: string | null;
  testedSha: string | null;
  testedTreeSha: string | null;
  policyRevision: string | null;
  changedPaths: string[];
  affectedWorkspaces: string[];
  buildOrderWorkspaces: string[];
  nodeMatrix: number[];
  requiredChecks: string[];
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

export type AnyClassificationPlan = ClassificationPlan | ClassificationPlanV1;

const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_EVENTS = new Set<string>(['pull_request', 'push', 'workflow_dispatch', 'schedule']);
const ALLOWED_PROFILES = new Set<string>(['FAST', 'STANDARD', 'FULL']);
const ALLOWED_LEGACY_MODES = new Set<string>(['governance', 'full']);
const ALLOWED_E2E = new Set<string>(['none', 'smoke', 'full']);
const MAX_ARRAY_LEN = 5000;

function isStrArr(v: unknown, maxLen = MAX_ARRAY_LEN): v is string[] {
  return (
    Array.isArray(v) &&
    v.length <= maxLen &&
    v.every((x) => typeof x === 'string' && x.length > 0 && !/[\r\n\0]/.test(x))
  );
}

function isSortedUnique(arr: readonly string[]): boolean {
  return arr.every((val, i) => i === 0 || arr[i - 1]! < val);
}

function isNonZeroSha(v: unknown): v is string {
  return typeof v === 'string' && SHA_RE.test(v) && !ZERO_SHA.test(v);
}

export function expectedRequiredChecks(profile: CiProfile, runE2e: boolean): string[] {
  if (profile === 'FAST') return ['check (node 24)'];
  const checks = ['check (node 22)', 'check (node 24)'];
  if (profile === 'FULL' || runE2e) checks.push('e2e (dashboard smoke)');
  return checks.sort();
}

export function computePlanDigest(plan: Omit<ClassificationPlan, 'planDigest'>): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion: plan.schemaVersion,
        repository: plan.repository,
        eventName: plan.eventName,
        prNumber: plan.prNumber,
        baseRef: plan.baseRef,
        profile: plan.profile,
        legacyMode: plan.legacyMode,
        reason: plan.reason,
        baseSha: plan.baseSha,
        headSha: plan.headSha,
        testedSha: plan.testedSha,
        testedTreeSha: plan.testedTreeSha,
        policyRevision: plan.policyRevision,
        changedPaths: [...plan.changedPaths],
        affectedWorkspaces: [...plan.affectedWorkspaces],
        buildOrderWorkspaces: [...plan.buildOrderWorkspaces],
        nodeMatrix: [...plan.nodeMatrix],
        requiredChecks: [...plan.requiredChecks],
        runDocsChecks: plan.runDocsChecks,
        runRoadmapChecks: plan.runRoadmapChecks,
        runAffectedChecks: plan.runAffectedChecks,
        runFullSuite: plan.runFullSuite,
        runNode22: plan.runNode22,
        runE2e: plan.runE2e,
        e2eSuite: plan.e2eSuite,
        trustSurfaceTouched: plan.trustSurfaceTouched,
      }),
    )
    .digest('hex');
}

function validateV2Semantics(p: ClassificationPlan): string | null {
  for (const k of ['headSha', 'testedSha', 'testedTreeSha', 'policyRevision'] as const) {
    if (!isNonZeroSha(p[k])) return `plan ${k} must be a non-zero 40-hex SHA`;
  }
  const isInitialPush = p.eventName === 'push' && p.baseSha !== null && ZERO_SHA.test(p.baseSha);
  if (!isInitialPush && !isNonZeroSha(p.baseSha))
    return 'plan baseSha must be a non-zero 40-hex SHA';
  if (p.eventName === 'pull_request') {
    if (!p.prNumber || p.baseRef !== 'main')
      return 'pull_request plan requires prNumber and baseRef=main';
    if (p.baseSha === p.headSha) return 'pull_request baseSha and headSha must differ';
    if (p.testedSha === p.headSha)
      return 'pull_request testedSha must be synthetic merge commit, not headSha';
  } else if (
    (p.eventName === 'workflow_dispatch' || p.eventName === 'schedule') &&
    (p.baseRef !== 'main' || p.profile !== 'FULL')
  ) {
    return `${p.eventName} plan requires baseRef=main and FULL profile`;
  }

  const expectedMatrix = p.profile === 'FAST' ? [24] : [22, 24];
  if (JSON.stringify(p.nodeMatrix) !== JSON.stringify(expectedMatrix))
    return 'nodeMatrix inconsistent with profile';
  if (
    p.profile === 'FAST' &&
    (p.runNode22 ||
      p.runAffectedChecks ||
      p.runFullSuite ||
      p.runE2e ||
      p.e2eSuite !== 'none' ||
      p.trustSurfaceTouched)
  ) {
    return 'FAST plan flags inconsistent';
  }
  if (
    p.profile === 'STANDARD' &&
    (!p.runNode22 ||
      !p.runAffectedChecks ||
      p.runFullSuite ||
      p.trustSurfaceTouched ||
      (p.runE2e ? p.e2eSuite === 'none' : p.e2eSuite !== 'none'))
  ) {
    return 'STANDARD plan flags inconsistent';
  }
  if (
    p.profile === 'FULL' &&
    (!p.runNode22 || !p.runAffectedChecks || !p.runFullSuite || !p.runE2e || p.e2eSuite !== 'full')
  ) {
    return 'FULL plan flags inconsistent';
  }
  if (
    JSON.stringify(p.requiredChecks) !== JSON.stringify(expectedRequiredChecks(p.profile, p.runE2e))
  ) {
    return 'requiredChecks inconsistent with profile/runE2e';
  }
  return null;
}

function validateV2Shape(raw: Record<string, unknown>): string | null {
  for (const key of Object.keys(raw)) if (!V2_KEYS.has(key)) return `unknown plan field: ${key}`;
  for (const key of V2_KEYS) if (!(key in raw)) return `missing required plan field: ${key}`;
  if (typeof raw['repository'] !== 'string' || !REPO_RE.test(raw['repository']))
    return 'invalid plan repository';
  if (typeof raw['eventName'] !== 'string' || !ALLOWED_EVENTS.has(raw['eventName']))
    return 'invalid plan eventName';
  const pr = raw['prNumber'];
  if (pr !== null && (typeof pr !== 'number' || !Number.isInteger(pr) || pr <= 0))
    return 'invalid plan prNumber';
  if (raw['baseRef'] !== null && (typeof raw['baseRef'] !== 'string' || !raw['baseRef'].trim()))
    return 'invalid plan baseRef';
  if (typeof raw['profile'] !== 'string' || !ALLOWED_PROFILES.has(raw['profile']))
    return 'invalid plan profile';
  if (typeof raw['legacyMode'] !== 'string' || !ALLOWED_LEGACY_MODES.has(raw['legacyMode']))
    return 'invalid plan legacyMode';
  if (typeof raw['reason'] !== 'string' || !raw['reason'].trim() || raw['reason'].length > 500)
    return 'invalid plan reason';
  for (const k of V2_SHA_KEYS)
    if (raw[k] !== null && (typeof raw[k] !== 'string' || !SHA_RE.test(raw[k])))
      return `invalid plan ${k}`;
  if (!isStrArr(raw['changedPaths']) || !isSortedUnique(raw['changedPaths']))
    return 'invalid or unsorted plan changedPaths';
  if (!isStrArr(raw['affectedWorkspaces']) || !isSortedUnique(raw['affectedWorkspaces']))
    return 'invalid or unsorted plan affectedWorkspaces';
  if (!isStrArr(raw['buildOrderWorkspaces'])) return 'invalid plan buildOrderWorkspaces';
  if (
    !Array.isArray(raw['nodeMatrix']) ||
    raw['nodeMatrix'].length === 0 ||
    !raw['nodeMatrix'].every((n) => n === 22 || n === 24)
  )
    return 'invalid plan nodeMatrix';
  if (
    !isStrArr(raw['requiredChecks'], 20) ||
    !isSortedUnique(raw['requiredChecks']) ||
    raw['requiredChecks'].length === 0
  )
    return 'invalid plan requiredChecks';
  for (const bk of V2_BOOL_KEYS)
    if (typeof raw[bk] !== 'boolean') return `invalid plan boolean ${bk}`;
  if (typeof raw['e2eSuite'] !== 'string' || !ALLOWED_E2E.has(raw['e2eSuite']))
    return 'invalid plan e2eSuite';
  if (typeof raw['planDigest'] !== 'string' || !/^[0-9a-f]{64}$/.test(raw['planDigest']))
    return 'invalid planDigest format';
  return validateV2Semantics(raw as unknown as ClassificationPlan);
}

export interface VerifyPlanExpected {
  repository: string;
  eventName?: string;
  headSha: string;
  baseSha: string;
  testedSha?: string | undefined;
  testedTreeSha?: string | undefined;
  policyRevision?: string | undefined;
  allowLegacyV1?: boolean | undefined;
}

export function parseAndVerifyPlan(
  rawJson: string | null | undefined,
  expected: VerifyPlanExpected,
): { ok: true; plan: AnyClassificationPlan } | { ok: false; reason: string } {
  if (!rawJson || rawJson.trim() === '')
    return { ok: false, reason: 'missing classification plan' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, reason: 'malformed classification plan JSON' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { ok: false, reason: 'classification plan must be a JSON object' };
  const obj = parsed as Record<string, unknown>;

  if (obj['schemaVersion'] === '1.0.0') {
    if (!expected.allowLegacyV1)
      return { ok: false, reason: 'legacy plan schemaVersion 1.0.0 rejected (v2 required)' };
    return verifyPlanV1(obj as unknown as ClassificationPlanV1, expected);
  }

  if (obj['schemaVersion'] !== '2.0.0') {
    return {
      ok: false,
      reason: `unsupported plan schemaVersion (${String(obj['schemaVersion'])})`,
    };
  }
  const shapeErr = validateV2Shape(obj);
  if (shapeErr) return { ok: false, reason: shapeErr };

  const plan = obj as unknown as ClassificationPlan;
  if (plan.repository !== expected.repository)
    return { ok: false, reason: `plan repository mismatch (${plan.repository})` };
  if (expected.eventName && plan.eventName !== expected.eventName)
    return { ok: false, reason: `plan eventName mismatch (${plan.eventName})` };
  if (plan.headSha !== expected.headSha || plan.baseSha !== expected.baseSha)
    return { ok: false, reason: 'plan SHA mismatch' };
  for (const k of ['testedSha', 'testedTreeSha', 'policyRevision'] as const) {
    if (expected[k] && plan[k] !== expected[k])
      return { ok: false, reason: `plan ${k} mismatch (${String(plan[k])})` };
  }
  const { planDigest, ...rest } = plan;
  if (planDigest !== computePlanDigest(rest))
    return { ok: false, reason: 'classification plan digest mismatch (tampered or stale)' };
  return { ok: true, plan };
}
