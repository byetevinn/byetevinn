import { compareSemver, hasChangelogReleaseEntry, parseReleaseTag, parseSemver } from './semver.ts';

export { compareSemver, hasChangelogReleaseEntry, parseReleaseTag, parseSemver };

const SHA_RE = /^[0-9a-f]{40}$/i;
const ZERO_SHA = /^0{40}$/;

export interface DeploymentRecord {
  id: number;
  sha: string;
  version?: string | null | undefined;
  environment: string;
  latestStatus: string | null;
  creatorLogin?: string | null | undefined;
  verifiedDeployRun?: boolean | undefined;
  createdAt: string;
}

const ALLOWED_DEPLOY_CREATORS = new Set(['github-actions[bot]', 'byetevinn']);
export { ALLOWED_DEPLOY_CREATORS };

export interface PublishedReleaseRecord {
  tagName: string;
  draft: boolean;
  prerelease: boolean;
  publishedAt: string | null;
  targetCommitish?: string | null | undefined;
}

export type PublishedReleasesResult =
  { ok: true; releases: readonly PublishedReleaseRecord[] } | { ok: false; error: string };

export type DeploymentBaselineResult =
  { ok: true; deployment: DeploymentRecord | null } | { ok: false; error: string };

export function findHighestPublishedRelease(
  releases: readonly PublishedReleaseRecord[],
): (PublishedReleaseRecord & { version: string }) | null {
  let best: (PublishedReleaseRecord & { version: string }) | null = null;
  for (const r of releases) {
    if (r.draft || !r.publishedAt) continue;
    const parsed = parseReleaseTag(r.tagName);
    if (!parsed) continue;
    if (!best || compareSemver(parsed.version, best.version) > 0) {
      best = { ...r, version: parsed.version };
    }
  }
  return best;
}

export interface ReleaseCdInput {
  pagesEnabled: boolean;
  repository: string;
  eventName: string;
  releaseAction?: string | undefined;
  githubRef?: string | undefined;
  githubSha?: string | undefined;
  tagName: string;
  tagObjectType: string;
  targetSha: string;
  releaseRecord: PublishedReleaseRecord | null;
  packageVersionAtSha: string | null;
  hasChangelogEntryAtSha: boolean;
  mainTipSha: string;
  isAncestorOfMain: boolean;
  fullCiRun: {
    id: number;
    attempt: number;
    headSha: string;
    treeMatchesTarget: boolean;
  } | null;
  publishedReleasesResult: PublishedReleasesResult;
  deploymentBaselineResult: DeploymentBaselineResult;
}

export interface ReleaseCdDecision {
  ok: boolean;
  eligible: boolean;
  tagName: string;
  targetVersion: string;
  targetSha: string;
  ciRunId: number | null;
  baselineSha: string | null;
  reason: string;
}

function checkVersionOrdering(
  targetVersion: string,
  targetSha: string,
  publishedReleasesResult: PublishedReleasesResult,
  deploymentBaselineResult: DeploymentBaselineResult,
): { ok: true; idempotent: boolean } | { ok: false; reason: string } {
  if (!publishedReleasesResult.ok) {
    return {
      ok: false,
      reason: `failed to verify published releases: ${publishedReleasesResult.error}`,
    };
  }
  if (!deploymentBaselineResult.ok) {
    return {
      ok: false,
      reason: `failed to verify deployment baseline: ${deploymentBaselineResult.error}`,
    };
  }
  const highest = findHighestPublishedRelease(publishedReleasesResult.releases);
  if (highest && compareSemver(targetVersion, highest.version) < 0) {
    return {
      ok: false,
      reason: `stale-release-behind-newer-published-release (${targetVersion} < ${highest.version})`,
    };
  }
  const lastSuccessfulDeployment = deploymentBaselineResult.deployment;
  if (lastSuccessfulDeployment?.version && parseSemver(lastSuccessfulDeployment.version)) {
    const cmp = compareSemver(targetVersion, lastSuccessfulDeployment.version);
    if (cmp < 0) {
      return {
        ok: false,
        reason: `release-regression-blocked (${targetVersion} < deployed ${lastSuccessfulDeployment.version})`,
      };
    }
    if (cmp === 0) {
      if (lastSuccessfulDeployment.sha !== targetSha) {
        return {
          ok: false,
          reason: `retag-sha-mismatch (version ${targetVersion} already deployed at ${lastSuccessfulDeployment.sha})`,
        };
      }
      return { ok: true, idempotent: true };
    }
  }
  return { ok: true, idempotent: false };
}

/** Fail-closed gate for release-driven GitHub Pages CD (#249). */
export function evaluateReleaseCd(input: ReleaseCdInput): ReleaseCdDecision {
  const baselineSha = input.deploymentBaselineResult.ok
    ? (input.deploymentBaselineResult.deployment?.sha ?? null)
    : null;
  const parsedTag = parseReleaseTag(input.tagName);
  const tag = parsedTag?.tagName ?? input.tagName;
  const targetVersion = parsedTag?.version ?? '';
  const fail = (reason: string): ReleaseCdDecision => ({
    ok: false,
    eligible: false,
    tagName: tag,
    targetVersion,
    targetSha: input.targetSha,
    ciRunId: null,
    baselineSha,
    reason,
  });

  if (!input.pagesEnabled) return fail('BYETEVINN_PAGES_ENABLED is not true');
  if (input.repository !== 'byetevinn/byetevinn') {
    return fail(`unexpected repository: ${input.repository}`);
  }
  if (input.eventName === 'release') {
    if (input.releaseAction !== 'published') {
      return fail(`release action not allowed: ${input.releaseAction ?? 'missing'}`);
    }
  } else if (input.eventName !== 'workflow_dispatch') {
    return fail(`unsupported CD trigger event: ${input.eventName}`);
  }
  if (!parsedTag) return fail(`invalid SemVer release tag: "${input.tagName}"`);
  if (input.githubRef !== `refs/tags/${tag}`) {
    return fail(
      `event ref mismatch: expected refs/tags/${tag}, got ${input.githubRef ?? 'missing'}`,
    );
  }
  if (input.tagObjectType !== 'tag') {
    return fail(`tag ${tag} must be an annotated tag (got ${input.tagObjectType || 'missing'})`);
  }
  if (!SHA_RE.test(input.targetSha) || ZERO_SHA.test(input.targetSha)) {
    return fail('resolved target SHA is empty or invalid');
  }
  if (!input.githubSha || input.githubSha.toLowerCase() !== input.targetSha.toLowerCase()) {
    return fail(
      `event SHA mismatch: GITHUB_SHA (${input.githubSha ?? 'missing'}) != ${input.targetSha}`,
    );
  }
  if (!input.releaseRecord || input.releaseRecord.draft || !input.releaseRecord.publishedAt) {
    return fail(`published non-draft GitHub Release not found for ${tag}`);
  }
  if (input.releaseRecord.tagName !== tag) {
    return fail(`release tag mismatch: ${input.releaseRecord.tagName} != ${tag}`);
  }
  if (
    input.releaseRecord.targetCommitish &&
    SHA_RE.test(input.releaseRecord.targetCommitish) &&
    input.releaseRecord.targetCommitish.toLowerCase() !== input.targetSha.toLowerCase()
  ) {
    return fail('release target_commitish SHA does not match annotated tag commit');
  }
  if (input.packageVersionAtSha !== targetVersion) {
    return fail(
      `package.json version (${input.packageVersionAtSha ?? 'missing'}) != tag version (${targetVersion})`,
    );
  }
  if (!input.hasChangelogEntryAtSha) {
    return fail(`CHANGELOG.md at ${input.targetSha} is missing section for v${targetVersion}`);
  }
  if (
    !SHA_RE.test(input.mainTipSha) ||
    ZERO_SHA.test(input.mainTipSha) ||
    !input.isAncestorOfMain
  ) {
    return fail('target SHA is not an ancestor of protected origin/main');
  }
  if (
    !input.fullCiRun ||
    input.fullCiRun.id < 1 ||
    input.fullCiRun.attempt < 1 ||
    (input.fullCiRun.headSha !== input.targetSha && !input.fullCiRun.treeMatchesTarget)
  ) {
    return fail('missing genuine FULL CI run on main for release SHA/tree');
  }
  const ordering = checkVersionOrdering(
    targetVersion,
    input.targetSha,
    input.publishedReleasesResult,
    input.deploymentBaselineResult,
  );
  if (!ordering.ok) return fail(ordering.reason);

  return {
    ok: true,
    eligible: true,
    tagName: tag,
    targetVersion,
    targetSha: input.targetSha,
    ciRunId: input.fullCiRun.id,
    baselineSha,
    reason: ordering.idempotent ? 'release-idempotent-redeploy' : 'release-cd-eligible',
  };
}

export interface RevalidationInput {
  repository: string;
  githubRef?: string | undefined;
  githubSha?: string | undefined;
  tagName: string;
  expectedTargetSha: string;
  remotePeeledSha: string;
  releaseRecord: PublishedReleaseRecord | null;
  publishedReleasesResult: PublishedReleasesResult;
  deploymentBaselineResult: DeploymentBaselineResult;
}

/** Revalidates tag immutability, event ref/SHA, and SemVer ordering before upload or deploy. */
export function evaluateReleaseRevalidation(input: RevalidationInput): {
  ok: boolean;
  reason: string;
} {
  if (input.repository !== 'byetevinn/byetevinn') {
    return { ok: false, reason: `unexpected repository: ${input.repository}` };
  }
  const parsedTag = parseReleaseTag(input.tagName);
  if (!parsedTag) return { ok: false, reason: `invalid SemVer release tag: "${input.tagName}"` };
  if (input.githubRef !== undefined && input.githubRef !== `refs/tags/${parsedTag.tagName}`) {
    return {
      ok: false,
      reason: `event ref mismatch: expected refs/tags/${parsedTag.tagName}, got ${input.githubRef}`,
    };
  }
  if (!SHA_RE.test(input.expectedTargetSha) || input.remotePeeledSha !== input.expectedTargetSha) {
    return {
      ok: false,
      reason: `tag ${parsedTag.tagName} moved or disappeared (${input.remotePeeledSha} != ${input.expectedTargetSha})`,
    };
  }
  if (
    input.githubSha !== undefined &&
    input.githubSha.toLowerCase() !== input.expectedTargetSha.toLowerCase()
  ) {
    return {
      ok: false,
      reason: `event SHA mismatch: GITHUB_SHA (${input.githubSha}) != ${input.expectedTargetSha}`,
    };
  }
  if (!input.releaseRecord || input.releaseRecord.draft || !input.releaseRecord.publishedAt) {
    return { ok: false, reason: `release ${parsedTag.tagName} is no longer published/non-draft` };
  }
  const ordering = checkVersionOrdering(
    parsedTag.version,
    input.expectedTargetSha,
    input.publishedReleasesResult,
    input.deploymentBaselineResult,
  );
  return ordering.ok ? { ok: true, reason: 'release-revalidation-ok' } : ordering;
}
