import { createHash } from 'node:crypto';

export type CiProfile = 'FAST' | 'STANDARD' | 'FULL';
export type LegacyCiMode = 'governance' | 'full';
export type E2eSuite = 'none' | 'smoke' | 'full';
export type CiEventName = 'pull_request' | 'push' | 'workflow_dispatch' | 'schedule';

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
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ALLOWED_EVENTS = new Set<string>(['pull_request', 'push', 'workflow_dispatch', 'schedule']);
const ALLOWED_PROFILES = new Set<string>(['FAST', 'STANDARD', 'FULL']);
const ALLOWED_LEGACY_MODES = new Set<string>(['governance', 'full']);
const ALLOWED_E2E = new Set<string>(['none', 'smoke', 'full']);
const MAX_ARRAY_LEN = 5000;

const V2_BOOL_KEYS = [
  'runDocsChecks',
  'runRoadmapChecks',
  'runAffectedChecks',
  'runFullSuite',
  'runNode22',
  'runE2e',
  'trustSurfaceTouched',
] as const;

const V2_SHA_KEYS = ['baseSha', 'headSha', 'testedSha', 'testedTreeSha', 'policyRevision'] as const;

const V2_KEYS = new Set<string>([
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

export function computePlanDigestV1(plan: Omit<ClassificationPlanV1, 'planDigest'>): string {
  const {
    schemaVersion,
    repository,
    eventName,
    profile,
    baseSha,
    headSha,
    changedPaths,
    affectedWorkspaces,
    buildOrderWorkspaces,
    nodeMatrix,
    runE2e,
    e2eSuite,
    trustSurfaceTouched,
  } = plan;
  return createHash('sha256')
    .update(
      JSON.stringify({
        schemaVersion,
        repository,
        eventName,
        profile,
        baseSha,
        headSha,
        changedPaths: [...changedPaths],
        affectedWorkspaces: [...affectedWorkspaces],
        buildOrderWorkspaces: [...buildOrderWorkspaces],
        nodeMatrix: [...nodeMatrix],
        runE2e,
        e2eSuite,
        trustSurfaceTouched,
      }),
    )
    .digest('hex');
}

export function computePlanDigest(plan: Omit<ClassificationPlan, 'planDigest'>): string {
  const canonical = {
    ...plan,
    changedPaths: [...plan.changedPaths],
    affectedWorkspaces: [...plan.affectedWorkspaces],
    buildOrderWorkspaces: [...plan.buildOrderWorkspaces],
    nodeMatrix: [...plan.nodeMatrix],
    requiredChecks: [...plan.requiredChecks],
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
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
  for (const k of V2_SHA_KEYS) {
    const v = raw[k];
    if (v !== null && (typeof v !== 'string' || !SHA_RE.test(v))) return `invalid plan ${k}`;
  }
  if (!isStrArr(raw['changedPaths']) || !isSortedUnique(raw['changedPaths']))
    return 'invalid or unsorted plan changedPaths';
  if (!isStrArr(raw['affectedWorkspaces']) || !isSortedUnique(raw['affectedWorkspaces']))
    return 'invalid or unsorted plan affectedWorkspaces';
  if (!isStrArr(raw['buildOrderWorkspaces'])) return 'invalid plan buildOrderWorkspaces';
  if (
    !Array.isArray(raw['nodeMatrix']) ||
    raw['nodeMatrix'].length === 0 ||
    !raw['nodeMatrix'].every((n) => n === 22 || n === 24)
  ) {
    return 'invalid plan nodeMatrix';
  }
  if (!isStrArr(raw['requiredChecks'], 20) || raw['requiredChecks'].length === 0)
    return 'invalid plan requiredChecks';
  for (const bk of V2_BOOL_KEYS)
    if (typeof raw[bk] !== 'boolean') return `invalid plan boolean ${bk}`;
  if (typeof raw['e2eSuite'] !== 'string' || !ALLOWED_E2E.has(raw['e2eSuite']))
    return 'invalid plan e2eSuite';
  if (typeof raw['planDigest'] !== 'string' || !/^[0-9a-f]{64}$/.test(raw['planDigest']))
    return 'invalid planDigest format';
  return null;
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
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: 'classification plan must be a JSON object' };
  }
  const obj = parsed as Record<string, unknown>;

  if (obj['schemaVersion'] === '1.0.0') {
    if (!expected.allowLegacyV1)
      return { ok: false, reason: 'legacy plan schemaVersion 1.0.0 rejected (v2 required)' };
    const p = obj as unknown as ClassificationPlanV1;
    if (p.repository !== expected.repository)
      return { ok: false, reason: `plan repository mismatch (${String(p.repository)})` };
    if (expected.eventName && p.eventName !== expected.eventName)
      return { ok: false, reason: `plan eventName mismatch (${String(p.eventName)})` };
    if (p.headSha !== expected.headSha)
      return { ok: false, reason: `plan headSha mismatch (${String(p.headSha)})` };
    if (p.baseSha !== expected.baseSha)
      return { ok: false, reason: `plan baseSha mismatch (${String(p.baseSha)})` };
    const { planDigest, ...rest } = p;
    if (planDigest !== computePlanDigestV1(rest))
      return { ok: false, reason: 'classification plan v1 digest mismatch' };
    return { ok: true, plan: p };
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
  if (plan.headSha !== expected.headSha)
    return { ok: false, reason: `plan headSha mismatch (${String(plan.headSha)})` };
  if (plan.baseSha !== expected.baseSha)
    return { ok: false, reason: `plan baseSha mismatch (${String(plan.baseSha)})` };
  if (expected.testedSha && plan.testedSha !== expected.testedSha)
    return { ok: false, reason: `plan testedSha mismatch (${String(plan.testedSha)})` };
  if (expected.testedTreeSha && plan.testedTreeSha !== expected.testedTreeSha)
    return { ok: false, reason: `plan testedTreeSha mismatch (${String(plan.testedTreeSha)})` };
  if (expected.policyRevision && plan.policyRevision !== expected.policyRevision)
    return { ok: false, reason: `plan policyRevision mismatch (${String(plan.policyRevision)})` };
  const { planDigest, ...rest } = plan;
  if (planDigest !== computePlanDigest(rest))
    return { ok: false, reason: 'classification plan digest mismatch (tampered or stale)' };
  return { ok: true, plan };
}
