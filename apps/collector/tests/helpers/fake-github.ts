import type { Transport, TransportRequest, TransportResponse } from '@byetevinn/github-client';

/** Deterministic in-memory GitHub used by tests (never the network). */
export interface FakeRepo {
  id: number;
  full: string;
  private?: boolean;
  fork?: boolean;
  commits?: unknown[];
  details?: Record<string, unknown>;
  prs?: unknown[];
  issues?: unknown[];
  languages?: Record<string, number>;
}

export interface FakeState {
  repos: FakeRepo[];
  official?: Array<{ date: string; contributionCount: number }>;
  calls: string[];
  failLanguages?: boolean;
  /** Maximum number of files the fake API ever lists for one commit (simulates the API ceiling). */
  fileCap?: number;
}

const ok = (data: unknown): TransportResponse => ({ status: 200, headers: {}, data });

export function fakeGithub(state: FakeState): Transport {
  return async (req: TransportRequest): Promise<TransportResponse> => {
    state.calls.push(`${req.method} ${req.url}`);
    if (req.url === '/user/repos') {
      const page = (req.params?.['page'] as number) ?? 1;
      const repos = state.repos.map((r) => ({
        id: r.id,
        full_name: r.full,
        private: r.private ?? false,
        fork: r.fork ?? false,
        archived: false,
        permissions: { admin: true, push: true, pull: true },
        owner: { type: 'User', login: r.full.split('/')[0] },
      }));
      return ok(repos.slice((page - 1) * 100, page * 100));
    }
    if (req.url === '/graphql') {
      const { query, variables } = req.params as {
        query: string;
        variables: Record<string, string>;
      };
      if (query.includes('contributionsCollection')) {
        return ok({
          data: {
            viewer: { login: 'me' },
            user: {
              login: 'me',
              contributionsCollection: {
                totalCommitContributions: 0,
                totalPullRequestContributions: 0,
                totalPullRequestReviewContributions: 0,
                totalIssueContributions: 0,
                restrictedContributionsCount: 0,
                contributionCalendar: {
                  totalContributions: 0,
                  weeks: [{ contributionDays: state.official ?? [] }],
                },
              },
            },
          },
        });
      }
      if (query.includes('node(id')) {
        const all = state.repos.flatMap((r) => [...(r.prs ?? []), ...(r.issues ?? [])]) as Array<
          Record<string, unknown>
        >;
        const parent = all.find((x) => x['id'] === variables['id']);
        const field = query.includes('reviews') ? 'reviews' : 'timelineItems';
        const rest = (parent?.[field === 'reviews' ? 'reviewsRest' : 'timelineRest'] ??
          []) as unknown[];
        const start = variables['after'] ? Number(String(variables['after']).slice(1)) : 0;
        const end = Math.min(rest.length, start + 100);
        return ok({
          data: {
            node: {
              [field]: {
                pageInfo: { hasNextPage: end < rest.length, endCursor: `c${end}` },
                nodes: rest.slice(start, end),
              },
            },
          },
        });
      }
      const repo = state.repos.find((r) => r.full === `${variables['owner']}/${variables['name']}`);
      const key = query.includes('pullRequests') ? 'pullRequests' : 'issues';
      const nodes = (key === 'pullRequests' ? repo?.prs : repo?.issues) ?? [];
      return ok({
        data: {
          repository: repo
            ? { [key]: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } }
            : null,
        },
      });
    }
    const m = /^\/repos\/([^/]+\/[^/]+)\/(commits|languages)(?:\/(.+))?$/.exec(req.url);
    if (m) {
      const repo = state.repos.find((r) => r.full === m[1]);
      if (!repo) return { status: 404, headers: {}, data: { message: 'Not Found' } };
      if (m[2] === 'languages')
        return state.failLanguages
          ? { status: 500, headers: {}, data: null }
          : ok(repo.languages ?? {});
      if (m[3]) {
        const d = (repo.details?.[m[3]] ?? {
          stats: { additions: 0, deletions: 0 },
          files: [],
        }) as {
          stats?: unknown;
          files?: unknown[];
        };
        if (d.files === undefined) return ok({ stats: d.stats });
        const per = (req.params?.['per_page'] as number) ?? 100;
        const page = (req.params?.['page'] as number) ?? 1;
        const listed = d.files.slice(0, state.fileCap ?? Number.POSITIVE_INFINITY);
        return ok({ ...d, files: listed.slice((page - 1) * per, page * per) });
      }
      // Like the real API, an `author` filter keeps only commits whose AUTHOR login matches
      // (trailer co-authors and aliases are not matched remotely).
      const author = req.params?.['author'] as string | undefined;
      const all = (repo.commits ?? []) as Array<{ author: { login: string } | null }>;
      return ok(
        all.filter((c) => author === undefined || c.author?.login === author).slice(0, 100),
      );
    }
    return { status: 404, headers: {}, data: null };
  };
}

export const commit = (
  sha: string,
  o: {
    login?: string | null;
    email?: string;
    message?: string;
    date?: string;
    parents?: number;
    committer?: string | null;
  } = {},
) => ({
  sha,
  parents: Array.from({ length: o.parents ?? 1 }, (_, i) => ({ sha: `p${i}` })),
  commit: {
    message: o.message ?? 'work',
    author: { email: o.email ?? 'someone@example.test', date: o.date ?? '2026-03-05T15:00:00Z' },
  },
  author: o.login === undefined ? { login: 'me' } : o.login === null ? null : { login: o.login },
  committer:
    o.committer === undefined
      ? { login: 'me' }
      : o.committer === null
        ? null
        : { login: o.committer },
});

export const detail = (files: Array<[string, number, number]>, total?: [number, number]) => ({
  stats: {
    additions: total?.[0] ?? files.reduce((a, f) => a + f[1], 0),
    deletions: total?.[1] ?? files.reduce((a, f) => a + f[2], 0),
  },
  files: files.map(([filename, additions, deletions]) => ({ filename, additions, deletions })),
});
