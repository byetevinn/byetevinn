import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  evaluateReleaseCd,
  evaluateReleaseRevalidation,
  findHighestPublishedRelease,
  hasChangelogReleaseEntry,
  parseReleaseTag,
  selectLastSuccessfulDeployment,
  type PublishedReleaseRecord,
  type ReleaseCdInput,
} from '../lib/cd-eligibility.ts';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_C = 'c'.repeat(40);

function baseInput(overrides: Partial<ReleaseCdInput> = {}): ReleaseCdInput {
  const release: PublishedReleaseRecord = {
    tagName: 'v0.9.0',
    draft: false,
    prerelease: true,
    publishedAt: '2026-12-09T18:00:00Z',
    targetCommitish: SHA_B,
  };
  return {
    pagesEnabled: true,
    repository: 'byetevinn/byetevinn',
    eventName: 'release',
    releaseAction: 'published',
    tagName: 'v0.9.0',
    tagObjectType: 'tag',
    targetSha: SHA_B,
    releaseRecord: release,
    packageVersionAtSha: '0.9.0',
    hasChangelogEntryAtSha: true,
    mainTipSha: SHA_C,
    isAncestorOfMain: true,
    fullCiRun: { id: 9001, attempt: 1, headSha: SHA_B, treeMatchesTarget: true },
    publishedReleases: [
      release,
      { tagName: 'v0.8.0', draft: false, prerelease: true, publishedAt: '2026-12-09T15:00:00Z' },
    ],
    lastSuccessfulDeployment: {
      id: 10,
      sha: SHA_A,
      version: '0.8.0',
      environment: 'github-pages',
      latestStatus: 'success',
      creatorLogin: 'github-actions[bot]',
      verifiedDeployRun: true,
      createdAt: '2026-12-09T15:05:00Z',
    },
    ...overrides,
  };
}

describe('Release-driven CD eligibility, SemVer ordering & anti-race (#249)', () => {
  it('parses and orders SemVer including prereleases and RCs without relying on latest', () => {
    expect(parseReleaseTag('v0.9.0')).toEqual({ tagName: 'v0.9.0', version: '0.9.0' });
    expect(parseReleaseTag('v1.0.0-rc.1')).toEqual({
      tagName: 'v1.0.0-rc.1',
      version: '1.0.0-rc.1',
    });
    expect(parseReleaseTag('0.9.0')).toBeNull();
    expect(parseReleaseTag('v01.0.0')).toBeNull();
    expect(parseReleaseTag('main')).toBeNull();

    expect(compareSemver('0.9.0', '0.8.0')).toBeGreaterThan(0);
    expect(compareSemver('0.11.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0-rc.1', '1.0.0-rc.2')).toBeLessThan(0);
    expect(compareSemver('1.0.0-rc.2', '1.0.0')).toBeLessThan(0);

    const highest = findHighestPublishedRelease([
      { tagName: 'v0.8.0', draft: false, prerelease: true, publishedAt: '2026-12-09T10:00:00Z' },
      {
        tagName: 'v1.0.0-rc.1',
        draft: false,
        prerelease: true,
        publishedAt: '2026-12-09T11:00:00Z',
      },
      { tagName: 'v1.0.0', draft: true, prerelease: false, publishedAt: null },
    ]);
    expect(highest?.tagName).toBe('v1.0.0-rc.1');

    expect(hasChangelogReleaseEntry('## Unreleased\n\n## v0.9.0 - 2026-12-09\n', '0.9.0')).toBe(
      true,
    );
    expect(hasChangelogReleaseEntry('## Unreleased\n\n## v0.8.0 - 2026-12-09\n', '0.9.0')).toBe(
      false,
    );
  });

  it('approves published release even when main has advanced, and allows idempotent redeploy', () => {
    const ok = evaluateReleaseCd(baseInput());
    expect(ok.ok).toBe(true);
    expect(ok.eligible).toBe(true);
    expect(ok.targetSha).toBe(SHA_B);
    expect(ok.reason).toBe('release-cd-eligible');

    const dispatch = evaluateReleaseCd(
      baseInput({
        eventName: 'workflow_dispatch',
        releaseAction: undefined,
        lastSuccessfulDeployment: {
          id: 11,
          sha: SHA_B,
          version: '0.9.0',
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-09T18:10:00Z',
        },
      }),
    );
    expect(dispatch.ok).toBe(true);
    expect(dispatch.reason).toBe('release-idempotent-redeploy');
  });

  it('rejects draft, non-release events, lightweight tags, mismatched version/changelog, and unmerged commits', () => {
    expect(evaluateReleaseCd(baseInput({ eventName: 'workflow_run' })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ eventName: 'push' })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ releaseAction: 'created' })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ tagObjectType: 'commit' })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ packageVersionAtSha: '0.8.0' })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ hasChangelogEntryAtSha: false })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ isAncestorOfMain: false })).ok).toBe(false);
    expect(evaluateReleaseCd(baseInput({ fullCiRun: null })).ok).toBe(false);
    expect(
      evaluateReleaseCd(
        baseInput({
          releaseRecord: {
            tagName: 'v0.9.0',
            draft: true,
            prerelease: true,
            publishedAt: null,
          },
        }),
      ).ok,
    ).toBe(false);
  });

  it('blocks stale/late releases, implicit rollbacks, and retag SHA mismatches', () => {
    const stale = evaluateReleaseCd(
      baseInput({
        publishedReleases: [
          {
            tagName: 'v0.9.0',
            draft: false,
            prerelease: true,
            publishedAt: '2026-12-09T18:00:00Z',
          },
          {
            tagName: 'v0.9.1',
            draft: false,
            prerelease: true,
            publishedAt: '2026-12-09T18:01:00Z',
          },
        ],
      }),
    );
    expect(stale.ok).toBe(false);
    expect(stale.reason).toContain('stale-release-behind-newer-published-release');

    const rollback = evaluateReleaseCd(
      baseInput({
        lastSuccessfulDeployment: {
          id: 12,
          sha: SHA_C,
          version: '0.9.1',
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-09T18:05:00Z',
        },
      }),
    );
    expect(rollback.ok).toBe(false);
    expect(rollback.reason).toContain('release-regression-blocked');

    const retag = evaluateReleaseCd(
      baseInput({
        lastSuccessfulDeployment: {
          id: 13,
          sha: SHA_A,
          version: '0.9.0',
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-09T18:05:00Z',
        },
      }),
    );
    expect(retag.ok).toBe(false);
    expect(retag.reason).toContain('retag-sha-mismatch');
  });

  it('enforces pre-upload and pre-deploy revalidation against retag and concurrent newer release', () => {
    const release: PublishedReleaseRecord = {
      tagName: 'v0.9.0',
      draft: false,
      prerelease: true,
      publishedAt: '2026-12-09T18:00:00Z',
    };
    expect(
      evaluateReleaseRevalidation({
        repository: 'byetevinn/byetevinn',
        tagName: 'v0.9.0',
        expectedTargetSha: SHA_B,
        remotePeeledSha: SHA_B,
        releaseRecord: release,
        publishedReleases: [release],
        lastSuccessfulDeployment: null,
      }).ok,
    ).toBe(true);

    expect(
      evaluateReleaseRevalidation({
        repository: 'byetevinn/byetevinn',
        tagName: 'v0.9.0',
        expectedTargetSha: SHA_B,
        remotePeeledSha: SHA_C,
        releaseRecord: release,
        publishedReleases: [release],
        lastSuccessfulDeployment: null,
      }).ok,
    ).toBe(false);

    expect(
      evaluateReleaseRevalidation({
        repository: 'byetevinn/byetevinn',
        tagName: 'v0.9.0',
        expectedTargetSha: SHA_B,
        remotePeeledSha: SHA_B,
        releaseRecord: release,
        publishedReleases: [
          release,
          {
            tagName: 'v0.9.1',
            draft: false,
            prerelease: true,
            publishedAt: '2026-12-09T18:02:00Z',
          },
        ],
        lastSuccessfulDeployment: null,
      }).ok,
    ).toBe(false);
  });

  it('selects newest verified github-pages deployment on main', () => {
    const selected = selectLastSuccessfulDeployment(
      [
        {
          id: 3,
          sha: SHA_C,
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'untrusted-actor',
          verifiedDeployRun: false,
          createdAt: '2026-12-09T18:10:00Z',
        },
        {
          id: 2,
          sha: SHA_B,
          environment: 'github-pages',
          latestStatus: 'failure',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-09T18:05:00Z',
        },
        {
          id: 1,
          sha: SHA_A,
          environment: 'github-pages',
          latestStatus: 'success',
          creatorLogin: 'github-actions[bot]',
          verifiedDeployRun: true,
          createdAt: '2026-12-09T18:00:00Z',
        },
      ],
      (sha) => sha === SHA_A || sha === SHA_B || sha === SHA_C,
    );
    expect(selected?.id).toBe(1);
  });
});
