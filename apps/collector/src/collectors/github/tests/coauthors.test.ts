import { describe, expect, it } from 'vitest';
import { createBudget, createGithubClient } from '@byetevinn/github-client';
import { commitsCollector } from '../commits.js';
import { commit, fakeGithub, type FakeState } from '../../../../tests/helpers/fake-github.js';
import type { CollectRequest } from '../../types.js';

const retry = { maxAttempts: 1, baseDelayMs: 1, maxDelayMs: 1 };
const mkWho = (over: object = {}) => ({
  login: 'me',
  emails: [] as string[],
  excludedLogins: ['metrics-bot'],
  ...over,
});
const world = (commits: unknown[], extra: Partial<FakeState['repos'][number]> = {}): FakeState => ({
  calls: [],
  repos: [{ id: 1, full: 'o/pub', commits, details: {}, ...extra }],
});
const run = async (s: FakeState, who = mkWho(), branches: string[] = []) => {
  const client = createGithubClient({ transport: fakeGithub(s), retry });
  const req: CollectRequest = {
    sourceId: 'repo:1',
    window: { from: '2026-02-01T00:00:00Z', to: '2026-03-10T15:00:00Z' },
    cursor: null,
    budget: createBudget(1000),
  };
  return commitsCollector(
    client,
    { who, methodologyVersion: 'm1', nameOf: () => 'o/pub' },
    { branches },
  ).collect(req);
};
const ids = (r: Awaited<ReturnType<typeof run>>) => r.events.map((e) => e.id).sort();

describe('F40: commit attribution is local, not a remote author filter', () => {
  it('counts a commit where I am only a co-author (trailer), with login-only identity', async () => {
    const s = world([
      commit('own', { login: 'me' }),
      commit('co', {
        login: 'someone-else',
        message: 'feat\n\nCo-authored-by: Me <me@example.test>',
      }),
      commit('other', { login: 'someone-else' }),
    ]);
    const r = await run(s, mkWho({ emails: ['me@example.test'] }));
    expect(ids(r)).toEqual(['commit.authored:global:co', 'commit.authored:global:own']);
  });

  it('never sends an `author` query parameter (it would hide co-authored commits)', async () => {
    const s = world([commit('own')]);
    await run(s, mkWho()); // login-only identity: previously triggered the remote filter
    const listing = s.calls.filter((c) => c.includes('/commits') && !c.includes('/commits/'));
    expect(listing.length).toBeGreaterThan(0);
    expect(listing.some((c) => c.includes('author'))).toBe(false);
  });

  it('matches authorized aliases (author e-mail) even when the login differs', async () => {
    const s = world([commit('alias', { login: null, email: 'Alias@Example.test' })]);
    const r = await run(s, mkWho({ emails: ['alias@example.test'] }));
    expect(ids(r)).toEqual(['commit.authored:global:alias']);
  });

  it('a commit only COMMITTED by me (someone else authored) is not mine', async () => {
    const s = world([commit('c1', { login: 'someone-else', committer: 'me' })]);
    expect(ids(await run(s))).toEqual([]);
  });

  it('excludes own automation (author or committer) and unauthorized actors', async () => {
    const s = world([
      commit('bot1', { login: 'metrics-bot' }),
      commit('bot2', { login: 'me', committer: 'metrics-bot' }),
      commit('x', { login: 'stranger' }),
    ]);
    expect(ids(await run(s))).toEqual([]);
  });

  it('the same commit read from several branches yields one event id (dedup by SHA)', async () => {
    const s = world([commit('dup')]);
    const a = await run(s, mkWho(), ['dev']);
    const b = await run(s, mkWho(), []);
    expect(ids(a)).toEqual(ids(b));
    expect(new Set(ids(a)).size).toBe(1);
  });

  it('merge commits are not counted', async () => {
    const s = world([commit('m', { parents: 2 })]);
    expect(ids(await run(s))).toEqual([]);
  });
});
