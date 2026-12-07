import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import { fakeGithub, type FakeState } from '../../../../tests/helpers/fake-github.js';
import {
  parsePublicContributionCalendar,
  publicOfficialCollector,
  verifyOfficialAgainstPublicCalendar,
} from '../official-public.js';
import { buildLiveConfig } from '../runtime.js';
import { runPipeline } from '../../../pipeline/pipeline.js';

const NOW = Date.parse('2026-03-10T15:00:00Z');

const htmlFor = (entries: Array<{ id: string; date: string; label: string }>) =>
  entries
    .map(
      (e) =>
        `<td data-date="${e.date}" id="${e.id}" class="ContributionCalendar-day"></td>` +
        `<tool-tip for="${e.id}">${e.label}</tool-tip>`,
    )
    .join('\n');

describe('A19.7-R1: unauthenticated public official calendar verification', () => {
  it('parses public contribution calendar HTML and verifies point-by-point equivalence', async () => {
    const html = htmlFor([
      { id: 'd1', date: '2026-03-01', label: 'No contributions on March 1st.' },
      { id: 'd2', date: '2026-03-02', label: '1 contribution on March 2nd.' },
      { id: 'd3', date: '2026-03-03', label: '1,234 contributions on March 3rd.' },
    ]);
    const parsed = parsePublicContributionCalendar(html);
    expect(parsed.get('2026-03-01')).toBe(0);
    expect(parsed.get('2026-03-02')).toBe(1);
    expect(parsed.get('2026-03-03')).toBe(1234);

    const authDays = new Map([
      ['2026-03-01', 0],
      ['2026-03-02', 1],
      ['2026-03-03', 1234],
    ]);
    const okRes = await verifyOfficialAgainstPublicCalendar({
      login: 'me',
      authenticatedDays: authDays,
      fromDay: '2026-03-01',
      toDay: '2026-03-03',
      fetcher: async () => ({ ok: true, text: html }),
    });
    expect(okRes.verified).toBe(true);

    const mismatch = await verifyOfficialAgainstPublicCalendar({
      login: 'me',
      authenticatedDays: new Map([
        ['2026-03-01', 0],
        ['2026-03-02', 2],
        ['2026-03-03', 1234],
      ]),
      fromDay: '2026-03-01',
      toDay: '2026-03-03',
      fetcher: async () => ({ ok: true, text: html }),
    });
    expect(mismatch.verified).toBe(false);
    expect(mismatch.reason).toBe('public-auth-mismatch');

    const missingDay = await verifyOfficialAgainstPublicCalendar({
      login: 'me',
      authenticatedDays: new Map([...authDays, ['2026-03-04', 5]]),
      fromDay: '2026-03-01',
      toDay: '2026-03-04',
      fetcher: async () => ({ ok: true, text: html }),
    });
    expect(missingDay.verified).toBe(false);
    expect(missingDay.reason).toBe('auth-day-missing-in-public');

    const failedFetch = await verifyOfficialAgainstPublicCalendar({
      login: 'me',
      authenticatedDays: authDays,
      fromDay: '2026-03-01',
      toDay: '2026-03-03',
      fetcher: async () => ({ ok: false, text: '' }),
    });
    expect(failedFetch.verified).toBe(false);
  });

  it('acknowledgement alone never bypasses suppression; only point-by-point verification clears official-scope-unverified', async () => {
    const world: FakeState = {
      calls: [],
      official: [{ date: '2026-03-02', contributionCount: 3 }],
      repos: [
        {
          id: 1,
          full: 'me/pub',
          private: false,
          languages: { TypeScript: 100 },
        },
      ],
    };
    const transport = fakeGithub(world);

    const authJson = JSON.stringify({
      login: 'me',
      authorized: true,
      collect: ['repo:1', 'official:me'],
      disclose: ['repo:1', 'official:me'],
      baselines: {
        'repo:1': { private: false, ownerLogin: 'me' },
        'official:me': { private: false, ownerLogin: 'me' },
      },
      purpose: 'public',
      officialAggregate: 'acknowledged',
    });

    // 1) Public official fetch fails -> official is unavailable, other metrics still publish (not blocked!)
    const fsFail = createMemoryFs();
    fsFail.files.set('authorization.json', authJson);
    const cfgFail = await buildLiveConfig({
      fs: fsFail,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport,
      publicOfficialFetcher: async () => ({ ok: false, text: '' }),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    const resFail = await runPipeline({ ...cfgFail.config!, bootstrap: true, initialDays: 10 });
    expect(resFail.exitCode).toBe(2); // partial because official failed, not blocked
    const appFail = JSON.parse(fsFail.files.get('published/approved.json')!);
    const marchFail = appFail.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(['unavailable', 'incomplete']).toContain(marchFail.metrics.officialContributions.status);
    expect(marchFail.metrics.commitsObserved).toEqual({ status: 'partial', value: 0 });

    // 2) Direct public calendar fetch succeeds (even if GraphQL had 0/different!) -> publishes exact 3
    const directWorld: FakeState = {
      calls: [],
      official: [],
      repos: [{ id: 1, full: 'me/pub', private: false, languages: { TypeScript: 100 } }],
    };
    const fsOk = createMemoryFs();
    fsOk.files.set('authorization.json', authJson);
    const matchingDays = Array.from({ length: 11 }, (_, i) => {
      const day = `2026-03-${String(i + 1).padStart(2, '0')}`;
      return {
        id: `d${i}`,
        date: day,
        label:
          day === '2026-03-02' ? '3 contributions on March 2nd.' : `No contributions on ${day}.`,
      };
    });
    const cfgOk = await buildLiveConfig({
      fs: fsOk,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(directWorld),
      publicOfficialFetcher: async () => ({ ok: true, text: htmlFor(matchingDays) }),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    const resOk = await runPipeline({ ...cfgOk.config!, bootstrap: true, initialDays: 10 });
    expect(resOk.exitCode).toBe(0);
    const appOk = JSON.parse(fsOk.files.get('published/approved.json')!);
    expect(appOk.coverage.find((c: { source: string }) => c.source === 'official').limits).toEqual(
      [],
    );
    const marchOk = appOk.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(marchOk.metrics.officialContributions).toEqual({ status: 'partial', value: 3 });
    expect(typeof publicOfficialCollector).toBe('function');
  });

  it('A19.7-R3: excludes legacy authenticated official events, removes zero days, handles partial window, and leaks zero identifiers', async () => {
    const fs = createMemoryFs();
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'official:me'],
        disclose: ['repo:1', 'official:me'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'official:me': { private: false, ownerLogin: 'me' },
        },
        purpose: 'public',
        officialAggregate: 'acknowledged',
      }),
    );
    // Legacy GraphQL world has 99 contributions on 2026-03-01 under `official:me`
    const legacyWorld: FakeState = {
      calls: [],
      official: [{ date: '2026-03-01', contributionCount: 99 }],
      repos: [{ id: 1, full: 'me/pub', private: false, languages: { TypeScript: 100 } }],
    };
    const cfgLegacy = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(legacyWorld),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(cfgLegacy.config!.authorization.disclose.has('official:me')).toBe(true);
    await runPipeline({ ...cfgLegacy.config!, bootstrap: true, initialDays: 10 });

    const world: FakeState = {
      calls: [],
      official: [],
      repos: [{ id: 1, full: 'me/pub', private: false, languages: { TypeScript: 100 } }],
    };

    // First public sync: 2026-03-10 has 4, 2026-03-01 is 0 in public calendar (legacy 99 must NOT mix!)
    const page1 = htmlFor([
      { id: 'd1', date: '2026-03-01', label: 'No contributions on March 1st.' },
      { id: 'd2', date: '2026-03-10', label: '4 contributions on March 10th.' },
    ]);
    const cfg1 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(world),
      publicOfficialFetcher: async () => ({ ok: true, text: page1 }),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    expect(cfg1.config!.authorization.disclose.has('official:me')).toBe(false);
    expect(cfg1.config!.authorization.disclose.has('official-public:me')).toBe(true);
    const res1 = await runPipeline({ ...cfg1.config!, bootstrap: true, initialDays: 10 });
    expect(res1.blocked).toBeUndefined();
    const app1 = JSON.parse(fs.files.get('published/approved.json')!);
    const march1 = app1.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(march1.metrics.officialContributions).toEqual({ status: 'partial', value: 4 });
    expect(fs.files.get('published/approved.json')).not.toMatch(/official-public:|official:me/);

    // Second public sync: 2026-03-10 drops to 0 -> zero-day removal replaces old 4 with 0!
    const page2 = htmlFor([
      { id: 'd1', date: '2026-03-01', label: 'No contributions on March 1st.' },
      { id: 'd2', date: '2026-03-10', label: 'No contributions on March 10th.' },
    ]);
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport: fakeGithub(world),
      publicOfficialFetcher: async () => ({ ok: true, text: page2 }),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline({ ...cfg2.config!, initialDays: 10 });
    const app2 = JSON.parse(fs.files.get('published/approved.json')!);
    const march2 = app2.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(march2.metrics.officialContributions).toEqual({ status: 'partial', value: 0 });

    // Partial window test: one year fails while recent year succeeds -> partial coverage, non-blocking
    const multi = await publicOfficialCollector('me', async (url) =>
      url.includes('2026')
        ? {
            ok: true,
            text: htmlFor([
              { id: 'd2', date: '2026-03-02', label: '2 contributions on March 2nd.' },
            ]),
          }
        : { ok: false, text: '' },
    ).collect({
      sourceId: 'official-public:me',
      window: { from: '2025-01-01T00:00:00Z', to: '2026-03-10T23:59:59Z' },
      cursor: null,
      budget: {
        remaining: () => 50,
        spend: () => {},
        spent: () => ({ rest: 0, graphql: 0 }),
      } as never,
    });
    expect(multi.events.map((e) => e.count)).toEqual([2]);
    expect(multi.gaps.length).toBe(1);
  });

  it('expands official-public sync window from 30d checkpoint to 365d and marks incomplete when an earlier year fails', async () => {
    const fs = createMemoryFs();
    fs.files.set(
      'authorization.json',
      JSON.stringify({
        login: 'me',
        authorized: true,
        collect: ['repo:1', 'official:me'],
        disclose: ['repo:1', 'official:me'],
        baselines: {
          'repo:1': { private: false, ownerLogin: 'me' },
          'official:me': { private: false, ownerLogin: 'me' },
        },
        purpose: 'public',
        officialAggregate: 'acknowledged',
      }),
    );
    const world: FakeState = {
      calls: [],
      official: [],
      repos: [{ id: 1, full: 'me/pub', private: false, languages: { TypeScript: 100 } }],
    };
    const fetcher = async (url: string) => {
      if (url.includes('2026')) {
        return {
          ok: true,
          text: htmlFor([
            { id: 'd1', date: '2026-03-02', label: '5 contributions on March 2nd.' },
            { id: 'd2', date: '2026-01-10', label: '7 contributions on January 10th.' },
          ]),
        };
      }
      return {
        ok: true,
        text: htmlFor([{ id: 'd0', date: '2025-11-15', label: '11 contributions on Nov 15th.' }]),
      };
    };
    // Simulate a prior 30-day sync checkpoint (initialDays: 30)
    const cfg1 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW,
      transport: fakeGithub(world),
      publicOfficialFetcher: fetcher,
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline({ ...cfg1.config!, bootstrap: true, initialDays: 30 });
    const app1 = JSON.parse(fs.files.get('published/approved.json')!);
    const r365Before = app1.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 365,
    );
    expect(r365Before.metrics.officialContributions).toEqual({ status: 'incomplete', value: 5 });

    // Next normal sync (without initialDays override) expands official-public to 365d
    const cfg2 = await buildLiveConfig({
      fs,
      env: { GITHUB_TOKEN: 't' },
      now: () => NOW + 60_000,
      transport: fakeGithub(world),
      publicOfficialFetcher: fetcher,
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline(cfg2.config!);
    const app2 = JSON.parse(fs.files.get('published/approved.json')!);
    const r365After = app2.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 365,
    );
    const r90After = app2.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 90,
    );
    const r7After = app2.periods.find(
      (p: { period: { granularity: string; days?: number } }) =>
        p.period.granularity === 'rolling' && p.period.days === 7,
    );
    expect(r7After).toBeDefined();
    expect(r90After.metrics.officialContributions.value).toBe(12);
    expect(r365After.metrics.officialContributions.value).toBe(23);
  });
});
