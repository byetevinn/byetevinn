import { describe, expect, it } from 'vitest';
import { publishDataset } from '@byetevinn/privacy';
import { PublicDatasetSchema, type PublicDataset } from '@byetevinn/contracts';
import {
  buildDataset,
  classifyChange,
  contentHashes,
  canonicalJson,
  invalidatesPrevious,
  type BuildInput,
  type Coverage,
} from '../../index.js';
import { ev, synthetic } from '../../../tests/helpers/testkit.js';

const GEN = '2026-03-10T15:00:00Z';
const ALL: Coverage[] = (
  ['official', 'commits', 'prs', 'issues', 'reviews', 'languages'] as const
).map((source) => ({
  source,
  status: 'complete',
  from: '2025-01-01',
  to: '2026-03-10',
}));
const SYNC = {
  state: 'ok',
  lastAttemptAt: '2026-03-10T14:58:00Z',
  lastPartialSyncAt: null,
  lastFullSyncAt: '2026-03-10T14:58:00Z',
  lastChangeAt: '2026-03-10T14:00:00Z',
  lastFullReconcileAt: null,
} as const;

const input = (events: unknown[], over: Partial<BuildInput> = {}): BuildInput => ({
  events,
  disclosed: new Set(['s1']),
  coverage: ALL,
  generatedAt: GEN,
  methodologyVersion: 'm1',
  sync: SYNC,
  languages: [{ basis: 'repository-bytes', language: 'TypeScript', percent: 80 }],
  synthetic: true,
  ...over,
});
const cell = (d: PublicDataset, p: object, id: string) =>
  (d.periods.find((x) => JSON.stringify(x.period) === JSON.stringify(p))!.metrics as any)[id];
const MONTH = (m: string) => ({ granularity: 'month', month: m });

describe('dataset builder', () => {
  const events = synthetic(2000, 11, Date.parse('2025-06-01T00:00:00Z'), 270);
  const { dataset } = buildDataset(input(events));

  it('produces a valid contract with metadata and coverage', () => {
    expect(PublicDatasetSchema.safeParse(dataset).success).toBe(true);
    expect(dataset.methodologyVersion).toBe('m1');
    expect(dataset.synthetic).toBe(true);
    expect(dataset.coverage).toHaveLength(6);
  });

  it('only counts disclosed sources (collection-only events never influence the result)', () => {
    const mixed = [
      ...events,
      ...synthetic(500, 99, Date.parse('2025-06-01T00:00:00Z'), 270, 'private-source'),
    ];
    expect(buildDataset(input(mixed)).dataset).toEqual(dataset);
    const more = buildDataset(
      input(mixed, { disclosed: new Set(['s1', 'private-source']) }),
    ).dataset;
    expect(more).not.toEqual(dataset);
  });

  it('keeps unavailable, zero, partial and future distinct', () => {
    const noReviews = buildDataset(
      input(events, { coverage: ALL.filter((c) => c.source !== 'reviews') }),
    ).dataset;
    expect(cell(noReviews, MONTH('2025-08'), 'reviewsSubmitted')).toEqual({
      status: 'unavailable',
      value: null,
    });
    expect(cell(dataset, MONTH('2026-03'), 'prsCreated').status).toBe('partial'); // open month
    const empty = buildDataset(input([])).dataset;
    expect(cell(empty, MONTH('2025-08'), 'prsCreated')).toEqual({ status: 'zero', value: 0 });
    const partialCov = buildDataset(
      input(events, { coverage: ALL.map((c) => ({ ...c, from: '2025-08-15' })), allMonths: false }),
    ).dataset;
    expect(cell(partialCov, MONTH('2025-08'), 'prsCreated').status).toBe('incomplete');
    expect(cell(partialCov, MONTH('2025-06'), 'prsCreated')).toEqual({
      status: 'unavailable',
      value: null,
    });
  });

  it('code metrics satisfy the arithmetic relations; missing diffs are incomplete, not zero', () => {
    const m = (id: string) => cell(dataset, MONTH('2025-08'), id).value;
    expect(m('linesModified')).toBe(m('linesAdded') + m('linesRemoved'));
    expect(m('netGrowth')).toBe(m('linesAdded') - m('linesRemoved'));
    expect(m('excludedVolume')).toBe(m('rawVolume') - m('adjustedVolume'));
    const noCode = events.map((e: any) => (e.code ? { ...e, code: undefined } : e));
    const d = buildDataset(input(noCode)).dataset;
    expect(cell(d, MONTH('2025-08'), 'linesAdded').status).toBe('incomplete');
  });

  it('merge rate uses the creation cohort, not same-month merges', () => {
    const evs = [
      ev('pr.created', '2026-01-10T15:00:00Z', { mergedAt: '2026-02-03T15:00:00Z' }),
      ev('pr.created', '2026-01-11T15:00:00Z', { mergedAt: '2026-02-04T15:00:00Z' }),
      ...Array.from({ length: 3 }, (_, i) => ev('pr.created', `2026-01-1${i + 2}T15:00:00Z`)),
      ev('pr.merged.authored', '2026-02-03T15:00:00Z', { cycleSeconds: 100 }),
      ev('pr.merged.authored', '2026-02-04T15:00:00Z', { cycleSeconds: 300 }),
    ];
    const d = buildDataset(input(evs)).dataset;
    expect(cell(d, MONTH('2026-01'), 'mergeRate').value).toBe(40);
    expect(cell(d, MONTH('2026-01'), 'prsMergedAuthored').status).toBe('zero');
    expect(cell(d, MONTH('2026-02'), 'prsMergedAuthored').value).toBe(2);
    expect(cell(d, MONTH('2026-02'), 'mergeRate').status).toBe('unavailable'); // no cohort, never divides by zero
    expect(cell(d, MONTH('2026-02'), 'medianPrCycleSeconds').value).toBe(200);
  });

  it('records: windows, granularity, ties, positivity and recomputation after removal', () => {
    const evs = [
      ev('commit.authored', '2025-05-10T15:00:00Z'),
      ev('commit.authored', '2025-05-10T16:00:00Z'),
      ev('commit.authored', '2025-07-04T15:00:00Z'),
      ev('commit.authored', '2025-07-04T16:00:00Z'),
      ev('commit.authored', '2026-02-01T15:00:00Z'),
    ];
    const rec = (d: PublicDataset, window: object, granularity: string) =>
      d.records.find(
        (r) =>
          r.metric === 'commitsObserved' &&
          r.granularity === granularity &&
          JSON.stringify(r.window) === JSON.stringify(window),
      );
    const d = buildDataset(input(evs)).dataset;
    expect(rec(d, { kind: 'history' }, 'day')).toMatchObject({
      value: 2,
      periods: ['2025-05-10', '2025-07-04'],
      tieCount: 2,
      status: 'observed',
    });
    expect(rec(d, { kind: 'year', year: 2026 }, 'day')).toMatchObject({
      value: 1,
      periods: ['2026-02-01'],
    });
    expect(rec(d, { kind: 'history' }, 'year')).toMatchObject({ value: 4, periods: ['2025'] });
    expect(rec(d, { kind: 'year', year: 2025 }, 'year')).toBeUndefined();
    expect(
      d.records.some((r) => r.value !== null && r.value <= 0 && r.metric !== 'netGrowth'),
    ).toBe(false);
    const after = buildDataset(input(evs.slice(2))).dataset;
    expect(rec(after, { kind: 'history' }, 'day')).toMatchObject({
      value: 2,
      periods: ['2025-07-04'],
    });
    expect(rec(buildDataset(input([evs[4]!])).dataset, { kind: 'history' }, 'day')?.value).toBe(1);
  });

  it('code records are incomplete while any commit lacks line statistics', () => {
    const withCode = ev('commit.authored', '2025-05-10T15:00:00Z', {
      code: { rawAdded: 5, rawRemoved: 1, adjAdded: 5, adjRemoved: 1 },
    });
    const without = ev('commit.authored', '2025-06-11T15:00:00Z');
    const find = (ds: PublicDataset) =>
      ds.records.find(
        (r) => r.metric === 'linesAdded' && r.granularity === 'day' && r.window.kind === 'history',
      )!;
    expect(find(buildDataset(input([withCode])).dataset).status).toBe('observed');
    expect(find(buildDataset(input([withCode, without])).dataset).status).toBe('incomplete');
  });

  it('never claims complete records for partial coverage', () => {
    const partial = ALL.map((c) => ({ ...c, from: '2025-09-01', status: 'partial' as const }));
    const find = (ds: PublicDataset) =>
      ds.records.find(
        (x) =>
          x.metric === 'commitsObserved' && x.granularity === 'day' && x.window.kind === 'history',
      )!;
    const d = buildDataset(input(events, { coverage: partial })).dataset;
    expect(find(d).status).toBe('incomplete');
    expect(find(d).coverage).toMatchObject({ complete: false, from: '2025-09-01' });
    // "History" means the collected history: the declared coverage range is always explicit.
    const bounded = ALL.map((c) => ({ ...c, from: '2025-09-01' }));
    expect(find(buildDataset(input(events, { coverage: bounded })).dataset).coverage.from).toBe(
      '2025-09-01',
    );
  });

  it('streaks: longest run and an open day does not break the current streak', () => {
    const evs = [8, 9, 10].map((n) =>
      ev('commit.authored', `2026-03-0${n === 10 ? '' : ''}${n === 10 ? '10' : n}T15:00:00Z`),
    );
    const d = buildDataset(
      input(evs.slice(0, 2).concat([ev('commit.authored', '2026-03-09T18:00:00Z')])),
    ).dataset;
    expect(cell(d, { granularity: 'history', from: '2025-01-01' }, 'longestStreak').value).toBe(2);
    expect(cell(d, { granularity: 'history', from: '2025-01-01' }, 'currentStreak').value).toBe(2); // today (03-10) still open
  });
});

describe('end to end through the privacy gate', () => {
  it('approves the candidate and leaks no canaries', () => {
    const canary = 'acme-internal-billing-repo';
    const evs = synthetic(800, 5, Date.parse('2025-06-01T00:00:00Z'), 270, canary);
    const { dataset } = buildDataset(input(evs, { disclosed: new Set([canary]) }));
    const approved = publishDataset(
      dataset,
      { authorized: true, allowSynthetic: true },
      { previous: 'first-publication' },
    );
    expect(JSON.stringify(approved)).not.toContain(canary);
    const again = publishDataset(
      approved,
      { authorized: true, allowSynthetic: true },
      { previous: approved },
    );
    expect(canonicalJson(again)).toBe(canonicalJson(approved));
    expect(() =>
      publishDataset(dataset, { authorized: true }, { previous: 'first-publication' }),
    ).toThrow(/SYNTHETIC_MISMATCH/);
  });
  it('rejects malformed events without echoing them', () => {
    const secret = 'ghp_' + 'a'.repeat(36);
    const err = (() => {
      try {
        buildDataset(input([{ id: secret, kind: 'commit.authored', occurredAt: secret }]));
      } catch (e) {
        return e as Error;
      }
    })();
    expect(err?.message).not.toContain(secret);
  });
});

describe('content hash', () => {
  const base = buildDataset(
    input(synthetic(300, 2, Date.parse('2025-06-01T00:00:00Z'), 270)),
  ).dataset;
  const hashes = (d: PublicDataset, auth = 'a1') => contentHashes(d, auth);

  it('ignores volatile timestamps and key order', () => {
    const touched = {
      ...base,
      generatedAt: '2026-03-10T15:05:00Z',
      sync: { ...base.sync, lastSuccessfulSyncAt: '2026-03-10T15:04:00Z' },
    };
    expect(hashes(touched)).toEqual(hashes(base));
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe(
      canonicalJson({ a: { c: 2, d: 1 }, b: 1 }),
    );
  });
  it('classifies the kind of change', () => {
    const h = hashes(base);
    const s = (d: PublicDataset) => d.sync.state;
    expect(classifyChange(null, h, 'ok', 'ok')).toBe('metrics');
    expect(classifyChange(h, hashes(base), 'ok', 'ok')).toBe('none');
    expect(classifyChange(h, hashes(base), 'ok', 'stale')).toBe('status-only');
    expect(classifyChange(h, hashes(base, 'a2'), 'ok', s(base))).toBe('authorization');
    expect(classifyChange(h, hashes({ ...base, methodologyVersion: 'm2' }), 'ok', 'ok')).toBe(
      'methodology',
    );
    expect(classifyChange(h, hashes({ ...base, coverage: [] }), 'ok', 'ok')).toBe('coverage');
    const changed = {
      ...base,
      languages: [{ basis: 'repository-bytes' as const, language: 'Python' as const, percent: 5 }],
    };
    expect(classifyChange(h, hashes(changed), 'ok', 'ok')).toBe('metrics');
    expect(
      invalidatesPrevious('authorization') &&
        invalidatesPrevious('methodology') &&
        !invalidatesPrevious('metrics'),
    ).toBe(true);
  });
});

describe('languages of authored changes (observed-changes)', () => {
  const lang = (ds: PublicDataset) => ds.languages.filter((l) => l.basis === 'observed-changes');
  const c = (at: string, code?: object) =>
    ev(
      'commit.authored',
      at,
      code
        ? { code: { rawAdded: 10, rawRemoved: 0, adjAdded: 10, adjRemoved: 0, ...code } as never }
        : {},
    );
  it('computes shares of adjusted changed lines with an honest denominator and its own basis', () => {
    const evs = [
      c('2025-05-10T15:00:00Z', {
        languages: { TypeScript: 60, Python: 20, Cobol: 10 },
        unclassifiedLines: 10,
      }),
      c('2025-05-11T15:00:00Z', { languages: { TypeScript: 40 } }),
    ];
    const { dataset } = buildDataset(
      input(evs, { languages: [{ basis: 'repository-bytes', language: 'Python', percent: 5 }] }),
    );
    expect(lang(dataset)).toEqual([
      { basis: 'observed-changes', language: 'TypeScript', percent: 71.4 },
      { basis: 'observed-changes', language: 'Python', percent: 14.2 },
    ]); // 100 of 140 lines; Cobol (not publishable) and unclassified stay in the denominator
    expect(dataset.languages.filter((l) => l.basis === 'repository-bytes')).toHaveLength(1); // never merged
  });
  it('is not published while any commit lacks statistics, and never exceeds 100', () => {
    const withStats = c('2025-05-10T15:00:00Z', { languages: { TypeScript: 10 } });
    expect(lang(buildDataset(input([withStats, c('2025-05-11T15:00:00Z')])).dataset)).toEqual([]);
    const many = c('2025-05-10T15:00:00Z', {
      languages: Object.fromEntries(
        [
          'TypeScript',
          'JavaScript',
          'Python',
          'HTML',
          'CSS',
          'Shell',
          'SQL',
          'Markdown',
          'JSON',
          'YAML',
          'Dockerfile',
        ].map((l) => [l, 3]),
      ),
    });
    expect(
      lang(buildDataset(input([many])).dataset).reduce((a, l) => a + l.percent, 0),
    ).toBeLessThanOrEqual(100);
  });

  it('F01 & RN09: emits all covered months by default and supports 25-month cap when allMonths is false', () => {
    const cov: Coverage[] = [
      { source: 'commits', status: 'complete', from: '2021-11-28', to: '2026-12-04' },
    ];
    const baseInput = {
      ...input([]),
      generatedAt: '2026-12-04T15:00:00Z',
      coverage: cov,
    };
    const pubMonths = buildDataset(baseInput).dataset.periods.filter(
      (p) => p.period.granularity === 'month',
    );
    expect(pubMonths).toHaveLength(62);
    expect(pubMonths[0]?.period).toEqual({ granularity: 'month', month: '2021-11' });
    expect(pubMonths.at(-1)?.period).toEqual({ granularity: 'month', month: '2026-12' });

    const cappedMonths = buildDataset({ ...baseInput, allMonths: false }).dataset.periods.filter(
      (p) => p.period.granularity === 'month',
    );
    expect(cappedMonths).toHaveLength(25);
    expect(cappedMonths[0]?.period).toEqual({ granularity: 'month', month: '2024-12' });

    const local = buildDataset({
      ...baseInput,
      synthetic: false,
      dataScope: 'private-aggregates',
      localOnly: true,
      allMonths: true,
    }).dataset;
    expect(local.localOnly).toBe(true);
    const localMonths = local.periods.filter((p) => p.period.granularity === 'month');
    expect(localMonths).toHaveLength(62);
    expect(localMonths[0]?.period).toEqual({ granularity: 'month', month: '2021-11' });
    expect(localMonths.at(-1)?.period).toEqual({ granularity: 'month', month: '2026-12' });
  });
});
