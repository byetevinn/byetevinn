import { describe, expect, it } from 'vitest';
import { fetchLastSuccessfulDeployment } from '../lib/cd-baseline.ts';
import { evaluateReleaseCd } from '../lib/cd-eligibility.ts';
import { type ApiGetFn } from '../lib/cd-github.ts';

const SHA_A = 'a'.repeat(40);
const SHA_B = 'b'.repeat(40);
const SHA_C = 'c'.repeat(40);

function deployRecord(id: number, sha: string, creator = 'byetevinn') {
  return {
    id,
    sha,
    environment: 'github-pages',
    created_at: '2026-12-09T15:00:00Z',
    creator: { login: creator },
  };
}

describe('CD baseline fail-closed resolution & smoke-retry (#249)', () => {
  it('fails closed when a served success deployment lacks verifiable workflow proof instead of falling back', () => {
    const apiGet: ApiGetFn = (ep) => {
      if (ep.startsWith('repos/byetevinn/byetevinn/deployments?environment=github-pages')) {
        return { ok: true, data: [deployRecord(2, SHA_B), deployRecord(1, SHA_A)] as never };
      }
      if (ep.includes('/deployments/2/statuses'))
        return { ok: true, data: [{ state: 'success' }] as never };
      if (ep.includes(`head_sha=${SHA_B}`))
        return { ok: true, data: { workflow_runs: [] } as never };
      return { ok: false, error: `unexpected ${ep}` };
    };
    const res = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet,
      isOnMain: () => true,
      getVersion: () => '0.8.0',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('lacks verifiable deploy-pages workflow proof');
  });

  it('fails closed when served deployment SHA is not an ancestor of main', () => {
    const apiGet: ApiGetFn = (ep) => {
      if (ep.startsWith('repos/byetevinn/byetevinn/deployments?environment=github-pages')) {
        return { ok: true, data: [deployRecord(2, SHA_B)] as never };
      }
      if (ep.includes('/deployments/2/statuses'))
        return { ok: true, data: [{ state: 'success' }] as never };
      if (ep.includes(`head_sha=${SHA_B}`)) {
        return {
          ok: true,
          data: {
            workflow_runs: [
              {
                id: 10,
                run_attempt: 1,
                path: '.github/workflows/deploy-pages.yml',
                head_sha: SHA_B,
                head_branch: 'v0.9.0',
                event: 'release',
                status: 'completed',
                conclusion: 'success',
              },
            ],
          } as never,
        };
      }
      if (ep.includes('/runs/10/attempts/1/jobs')) {
        return {
          ok: true,
          data: { jobs: [{ name: 'deploy', status: 'completed', conclusion: 'success' }] } as never,
        };
      }
      return { ok: false, error: `unexpected ${ep}` };
    };
    const res = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet,
      isOnMain: () => false,
      getVersion: () => '0.9.0',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain('not an ancestor of protected main');
  });

  it('paginates workflow runs for served deployment and treats inactive-after-success as served', () => {
    const page1Runs = Array.from({ length: 100 }, (_, i) => ({
      id: i + 1,
      run_attempt: 1,
      path: '.github/workflows/ci.yml',
      head_sha: SHA_B,
      head_branch: 'main',
      event: 'push',
      status: 'completed',
      conclusion: 'success',
    }));
    const page2Runs = [
      {
        id: 200,
        run_attempt: 1,
        path: '.github/workflows/deploy-pages.yml',
        head_sha: SHA_B,
        head_branch: 'v0.9.0',
        event: 'release',
        status: 'completed',
        conclusion: 'success',
      },
    ];
    const apiGet: ApiGetFn = (ep) => {
      if (ep.startsWith('repos/byetevinn/byetevinn/deployments?environment=github-pages')) {
        return { ok: true, data: [deployRecord(2, SHA_B)] as never };
      }
      if (ep.includes('/deployments/2/statuses')) {
        return { ok: true, data: [{ state: 'inactive' }, { state: 'success' }] as never };
      }
      if (ep.includes(`head_sha=${SHA_B}`) && ep.endsWith('page=1')) {
        return { ok: true, data: { workflow_runs: page1Runs } as never };
      }
      if (ep.includes(`head_sha=${SHA_B}`) && ep.endsWith('page=2')) {
        return { ok: true, data: { workflow_runs: page2Runs } as never };
      }
      if (ep.includes('/runs/200/attempts/1/jobs')) {
        return {
          ok: true,
          data: { jobs: [{ name: 'deploy', status: 'completed', conclusion: 'success' }] } as never,
        };
      }
      return { ok: false, error: `unexpected ${ep}` };
    };
    const res = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet,
      isOnMain: () => true,
      getVersion: () => '0.9.0',
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.deployment?.version).toBe('0.9.0');
  });

  it('allows idempotent retry of same release when deploy-pages succeeded but post-deploy smoke failed', () => {
    const apiGet: ApiGetFn = (ep) => {
      if (ep.startsWith('repos/byetevinn/byetevinn/deployments?environment=github-pages')) {
        return { ok: true, data: [deployRecord(5, SHA_B)] as never };
      }
      if (ep.includes('/deployments/5/statuses'))
        return { ok: true, data: [{ state: 'success' }] as never };
      if (ep.includes(`head_sha=${SHA_B}`)) {
        return {
          ok: true,
          data: {
            workflow_runs: [
              {
                id: 300,
                run_attempt: 1,
                path: '.github/workflows/deploy-pages.yml',
                head_sha: SHA_B,
                head_branch: 'v0.9.0',
                event: 'release',
                status: 'completed',
                conclusion: 'failure',
              },
            ],
          } as never,
        };
      }
      if (ep.includes('/runs/300/attempts/1/jobs')) {
        return {
          ok: true,
          data: {
            jobs: [
              {
                name: 'deploy',
                status: 'completed',
                conclusion: 'failure',
                steps: [
                  {
                    name: 'Run actions/deploy-pages@368f82528645a54fb793d4d04e342629a3f51346',
                    conclusion: 'success',
                  },
                  {
                    name: 'Verificar versão, tag e SHA publicados no Pages',
                    conclusion: 'failure',
                  },
                ],
              },
            ],
          } as never,
        };
      }
      return { ok: false, error: `unexpected ${ep}` };
    };

    const baseline = fetchLastSuccessfulDeployment('byetevinn/byetevinn', SHA_C, {
      apiGet,
      isOnMain: () => true,
      getVersion: () => '0.9.0',
    });
    expect(baseline.ok).toBe(true);
    if (!baseline.ok) return;
    expect(baseline.deployment?.version).toBe('0.9.0');

    const retry = evaluateReleaseCd({
      pagesEnabled: true,
      repository: 'byetevinn/byetevinn',
      eventName: 'workflow_dispatch',
      githubRef: 'refs/tags/v0.9.0',
      githubSha: SHA_B,
      tagName: 'v0.9.0',
      tagObjectType: 'tag',
      targetSha: SHA_B,
      releaseRecord: {
        tagName: 'v0.9.0',
        draft: false,
        prerelease: true,
        publishedAt: '2026-12-09T18:00:00Z',
      },
      packageVersionAtSha: '0.9.0',
      hasChangelogEntryAtSha: true,
      mainTipSha: SHA_C,
      isAncestorOfMain: true,
      fullCiRun: { id: 9001, attempt: 1, headSha: SHA_B, treeMatchesTarget: true },
      publishedReleasesResult: {
        ok: true,
        releases: [
          {
            tagName: 'v0.9.0',
            draft: false,
            prerelease: true,
            publishedAt: '2026-12-09T18:00:00Z',
          },
        ],
      },
      deploymentBaselineResult: baseline,
    });
    expect(retry.ok).toBe(true);
    expect(retry.reason).toBe('release-idempotent-redeploy');
  });
});
