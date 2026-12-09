import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  evaluateReleaseCd,
  evaluateReleaseRevalidation,
  findHighestPublishedRelease,
  hasChangelogReleaseEntry,
  parseReleaseTag,
  type PublishedReleaseRecord,
  type ReleaseCdInput,
} from '../lib/cd-eligibility.ts';
import { fetchLastSuccessfulDeployment } from '../lib/cd-baseline.ts';
import { fetchPublishedReleases, type ApiGetFn } from '../lib/cd-github.ts';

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
    githubRef: 'refs/tags/v0.9.0',
    githubSha: SHA_B,
    tagName: 'v0.9.0',
    tagObjectType: 'tag',
    targetSha: SHA_B,
    releaseRecord: release,
    packageVersionAtSha: '0.9.0',
    hasChangelogEntryAtSha: true,
    mainTipSha: SHA_C,
    isAncestorOfMain: true,
    fullCiRun: { id: 9001, attempt: 1, headSha: SHA_B, treeMatchesTarget: true },
    publishedReleasesResult: {
      ok: true,
      releases: [
        release,
        { tagName: 'v0.8.0', draft: false, prerelease: true, publishedAt: '2026-12-09T15:00:00Z' },
      ],
    },
    deploymentBaselineResult: {
      ok: true,
      deployment: {
        id: 10,
        sha: SHA_A,
        version: '0.8.0',
        environment: 'github-pages',
        latestStatus: 'success',
        creatorLogin: 'github-actions[bot]',
        verifiedDeployRun: true,
        createdAt: '2026-12-09T15:05:00Z',
      },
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

  it('approves published release on tag ref and allows idempotent redeploy', () => {
    const ok = evaluateReleaseCd(baseInput());
    expect(ok.ok).toBe(true);
    expect(ok.eligible).toBe(true);
    expect(ok.targetSha).toBe(SHA_B);
    expect(ok.reason).toBe('release-cd-eligible');

    const dispatch = evaluateReleaseCd(
      baseInput({
        eventName: 'workflow_dispatch',
        releaseAction: undefined,
        deploymentBaselineResult: {
          ok: true,
          deployment: {
            id: 11,
            sha: SHA_B,
            version: '0.9.0',
            environment: 'github-pages',
            latestStatus: 'success',
            creatorLogin: 'github-actions[bot]',
            verifiedDeployRun: true,
            createdAt: '2026-12-09T18:10:00Z',
          },
        },
      }),
    );
    expect(dispatch.ok).toBe(true);
    expect(dispatch.reason).toBe('release-idempotent-redeploy');
  });

  it('rejects wrong event ref (main), event SHA mismatch (post-event retag), and API failures', () => {
    const mainRef = evaluateReleaseCd(baseInput({ githubRef: 'refs/heads/main' }));
    expect(mainRef.ok).toBe(false);
    expect(mainRef.reason).toContain('event ref mismatch');

    const shaMismatch = evaluateReleaseCd(baseInput({ githubSha: SHA_C }));
    expect(shaMismatch.ok).toBe(false);
    expect(shaMismatch.reason).toContain('event SHA mismatch');

    const relErr = evaluateReleaseCd(
      baseInput({ publishedReleasesResult: { ok: false, error: 'rate limit' } }),
    );
    expect(relErr.ok).toBe(false);
    expect(relErr.reason).toContain('failed to verify published releases');

    const depErr = evaluateReleaseCd(
      baseInput({ deploymentBaselineResult: { ok: false, error: 'timeout' } }),
    );
    expect(depErr.ok).toBe(false);
    expect(depErr.reason).toContain('failed to verify deployment baseline');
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
          releaseRecord: { tagName: 'v0.9.0', draft: true, prerelease: true, publishedAt: null },
        }),
      ).ok,
    ).toBe(false);
  });

  it('blocks stale/late releases, implicit rollbacks, and retag SHA mismatches', () => {
    const stale = evaluateReleaseCd(
      baseInput({
        publishedReleasesResult: {
          ok: true,
          releases: [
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
        },
      }),
    );
    expect(stale.ok).toBe(false);
    expect(stale.reason).toContain('stale-release-behind-newer-published-release');

    const dep = (id: number, sha: string, version: string) => ({
      ok: true as const,
      deployment: {
        id,
        sha,
        version,
        environment: 'github-pages',
        latestStatus: 'success',
        creatorLogin: 'github-actions[bot]',
        verifiedDeployRun: true,
        createdAt: '2026-12-09T18:05:00Z',
      },
    });
    const rollback = evaluateReleaseCd(
      baseInput({ deploymentBaselineResult: dep(12, SHA_C, '0.9.1') }),
    );
    expect(rollback.ok).toBe(false);
    expect(rollback.reason).toContain('release-regression-blocked');

    const retag = evaluateReleaseCd(
      baseInput({ deploymentBaselineResult: dep(13, SHA_A, '0.9.0') }),
    );
    expect(retag.ok).toBe(false);
    expect(retag.reason).toContain('retag-sha-mismatch');
  });

  it('enforces pre-upload and pre-deploy revalidation against retag, ref mismatch, and API errors', () => {
    const release: PublishedReleaseRecord = {
      tagName: 'v0.9.0',
      draft: false,
      prerelease: true,
      publishedAt: '2026-12-09T18:00:00Z',
    };
    const baseReval = {
      repository: 'byetevinn/byetevinn',
      githubRef: 'refs/tags/v0.9.0',
      githubSha: SHA_B,
      tagName: 'v0.9.0',
      expectedTargetSha: SHA_B,
      remotePeeledSha: SHA_B,
      releaseRecord: release,
      publishedReleasesResult: { ok: true as const, releases: [release] },
      deploymentBaselineResult: { ok: true as const, deployment: null },
    };
    expect(evaluateReleaseRevalidation(baseReval).ok).toBe(true);
    expect(evaluateReleaseRevalidation({ ...baseReval, remotePeeledSha: SHA_C }).ok).toBe(false);
    expect(evaluateReleaseRevalidation({ ...baseReval, githubRef: 'refs/heads/main' }).ok).toBe(
      false,
    );
    expect(
      evaluateReleaseRevalidation({
        ...baseReval,
        publishedReleasesResult: { ok: false, error: '502' },
      }).ok,
    ).toBe(false);
    expect(
      evaluateReleaseRevalidation({
        ...baseReval,
        deploymentBaselineResult: { ok: false, error: '502' },
      }).ok,
    ).toBe(false);
  });

  it('paginates releases across multiple pages and fails closed on API error', () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      tag_name: `v0.1.${i}`,
      draft: false,
      prerelease: true,
      published_at: '2026-12-01T00:00:00Z',
    }));
    const page2 = [
      { tag_name: 'v0.9.1', draft: false, prerelease: true, published_at: '2026-12-09T00:00:00Z' },
    ];
    const pagedGet: ApiGetFn = (ep) => {
      if (ep.endsWith('page=1')) return { ok: true, data: page1 as never };
      if (ep.endsWith('page=2')) return { ok: true, data: page2 as never };
      return { ok: false, error: 'unexpected' };
    };
    const res = fetchPublishedReleases('byetevinn/byetevinn', pagedGet);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.releases).toHaveLength(101);
      expect(findHighestPublishedRelease(res.releases)?.tagName).toBe('v0.9.1');
    }

    const failPage2 = fetchPublishedReleases('byetevinn/byetevinn', (ep) =>
      ep.endsWith('page=1') ? { ok: true, data: page1 as never } : { ok: false, error: 'api down' },
    );
    expect(failPage2.ok).toBe(false);
  });

  it('stops querying older deployments once newest verified baseline is resolved and fails closed on API errors', () => {
    const calls: string[] = [];
    const apiGet: ApiGetFn = (ep) => {
      calls.push(ep);
      if (ep.startsWith('repos/byetevinn/byetevinn/deployments?environment=github-pages')) {
        return {
          ok: true,
          data: [
            {
              id: 2,
              sha: SHA_B,
              environment: 'github-pages',
              created_at: '2026-12-09T15:00:00Z',
              creator: { login: 'byetevinn' },
            },
            {
              id: 1,
              sha: SHA_A,
              environment: 'github-pages',
              created_at: '2026-12-09T10:00:00Z',
              creator: { login: 'byetevinn' },
            },
          ] as never,
        };
      }
      if (ep.includes('/deployments/2/statuses'))
        return { ok: true, data: [{ state: 'success' }] as never };
      if (ep.includes(`head_sha=${SHA_B}`)) {
        return {
          ok: true,
          data: {
            workflow_runs: [
              {
                id: 500,
                run_attempt: 1,
                path: '.github/workflows/deploy-pages.yml',
                head_sha: SHA_B,
                head_branch: 'main',
                event: 'workflow_run',
                status: 'completed',
                conclusion: 'success',
              },
            ],
          } as never,
        };
      }
      if (ep.includes('/runs/500/attempts/1/jobs')) {
        return {
          ok: true,
          data: { jobs: [{ name: 'deploy', status: 'completed', conclusion: 'success' }] } as never,
        };
      }
      return { ok: false, error: `unexpected call ${ep}` };
    };

    const baseline = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet,
      isOnMain: () => true,
      getVersion: () => '0.8.0',
    });
    expect(baseline.ok).toBe(true);
    if (baseline.ok) expect(baseline.deployment?.id).toBe(2);
    expect(calls.some((c) => c.includes('/deployments/1/'))).toBe(false);

    const statusErr = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet: (ep) =>
        ep.includes('/statuses')
          ? { ok: false, error: '503' }
          : {
              ok: true,
              data: [
                {
                  id: 2,
                  sha: SHA_B,
                  environment: 'github-pages',
                  created_at: '2026-12-09T15:00:00Z',
                  creator: { login: 'byetevinn' },
                },
              ] as never,
            },
      isOnMain: () => true,
      getVersion: () => '0.8.0',
    });
    expect(statusErr.ok).toBe(false);
  });
});
