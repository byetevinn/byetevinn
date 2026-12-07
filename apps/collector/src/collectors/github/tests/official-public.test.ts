import { describe, expect, it } from 'vitest';
import { createMemoryFs } from '@byetevinn/storage';
import { fakeGithub, type FakeState } from '../../../../tests/helpers/fake-github.js';
import {
  parsePublicContributionCalendar,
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

    // 1) Acknowledged WITHOUT public match -> stays suppressed & official-scope-unverified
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
    await runPipeline({ ...cfgFail.config!, bootstrap: true, initialDays: 10 });
    const appFail = JSON.parse(fsFail.files.get('published/approved.json')!);
    expect(
      appFail.coverage.find((c: { source: string }) => c.source === 'official').limits,
    ).toEqual(['official-scope-unverified']);
    const marchFail = appFail.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(marchFail.metrics.officialContributions.status).toBe('suppressed');

    // 2) Acknowledged WITH point-by-point public match -> verified & exact 3 published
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
      transport,
      publicOfficialFetcher: async () => ({ ok: true, text: htmlFor(matchingDays) }),
      base: { mode: 'sync', owner: 'me', methodologyVersion: 'm1', budget: 200, dryRun: false },
    });
    await runPipeline({ ...cfgOk.config!, bootstrap: true, initialDays: 10 });
    const appOk = JSON.parse(fsOk.files.get('published/approved.json')!);
    expect(appOk.coverage.find((c: { source: string }) => c.source === 'official').limits).toEqual(
      [],
    );
    const marchOk = appOk.periods.find(
      (p: { period: { granularity: string; month?: string } }) =>
        p.period.granularity === 'month' && p.period.month === '2026-03',
    );
    expect(marchOk.metrics.officialContributions).toEqual({ status: 'partial', value: 3 });
  });
});
