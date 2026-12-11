import { describe, expect, it } from 'vitest';
import { periodKey } from '@byetevinn/contracts';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { publishDataset, type ApprovedDataset } from '../../index.js';

const AUTH = { authorized: true, allowSynthetic: true };
const NEXT = '2026-02-05T12:05:00Z';
const base = (): any => structuredClone(syntheticDataset());
const open = (metrics: object, month = '2026-02') => {
  const d = base();
  d.periods = [{ period: { granularity: 'month', month }, state: 'partial', metrics }];
  return d;
};
const first = (d: unknown): ApprovedDataset =>
  publishDataset(d, AUTH, { previous: 'first-publication' });
const next = (d: any, previous: ApprovedDataset): ApprovedDataset =>
  publishDataset({ ...d, generatedAt: NEXT }, AUTH, { previous });
const cell = (o: ApprovedDataset, id: string): unknown => (o.periods[0]!.metrics as any)[id];

describe('F21: small variations are held across status transitions', () => {
  const part = (v: number) => ({ status: 'partial', value: v });
  const inc = (v: number) => ({ status: 'incomplete', value: v });
  it.each([
    ['partial → incomplete', part(12), inc(14), inc(12)],
    ['incomplete → partial', inc(12), part(13), part(12)],
    ['partial 0 → partial small', part(0), part(3), part(0)],
  ])('%s keeps the previous number', (_n, before, now, expected) => {
    const prev = first(open({ prsCreated: before }));
    expect(cell(next(open({ prsCreated: now }), prev), 'prsCreated')).toEqual(expected);
  });
  it('lets a large change through and does not hold a hidden previous value', () => {
    const prev = first(open({ prsCreated: { status: 'partial', value: 12 } }));
    expect(
      cell(next(open({ prsCreated: { status: 'incomplete', value: 40 } }), prev), 'prsCreated'),
    ).toEqual({ status: 'incomplete', value: 40 });
    const hidden = first(open({ prsCreated: { status: 'unavailable', value: null } }));
    expect(
      cell(next(open({ prsCreated: { status: 'partial', value: 20 } }), hidden), 'prsCreated'),
    ).toEqual({ status: 'partial', value: 20 });
  });
  it('holds related metrics and derived figures together across a transition', () => {
    const m = (a: number, r: number, status: string) => ({
      linesAdded: { status, value: a },
      linesRemoved: { status, value: r },
      linesModified: { status, value: a + r },
      netGrowth: { status, value: a - r },
    });
    const prev = first(open(m(900, 1000, 'partial')));
    const out = next(open(m(902, 1000, 'incomplete')), prev);
    expect(cell(out, 'linesAdded')).toEqual({ status: 'incomplete', value: 900 });
    expect(cell(out, 'linesModified')).toEqual({ status: 'incomplete', value: 1900 });
  });
  it('holds record and language changes that are small', () => {
    const withExtras = (value: number, status: string, pct: number) => {
      const d = base();
      d.records = [
        {
          metric: 'commitsObserved',
          window: { kind: 'history' },
          granularity: 'day',
          status,
          value,
          periods: ['2025-06-10'],
          tieCount: 1,
          coverage: { from: '2025-01-01', to: '2026-02-04', complete: status === 'observed' },
        },
      ];
      d.languages = [{ basis: 'repository-bytes', language: 'TypeScript', percent: pct }];
      return d;
    };
    const prev = first(withExtras(20, 'observed', 70));
    const out = next(withExtras(22, 'incomplete', 71), prev);
    expect(out.records[0]).toMatchObject({ value: 20, status: 'incomplete' });
    expect(out.languages[0]!.percent).toBe(70);
    const moved = next(withExtras(40, 'observed', 75), prev);
    expect(moved.records[0]!.value).toBe(40);
    expect(moved.languages[0]!.percent).toBe(75);
  });
});

describe('F21: an invalidated previous snapshot never constrains nor feeds the next one', () => {
  it('does not hold values from a snapshot produced under another authorization', () => {
    const prev = first(open({ prsCreated: { status: 'partial', value: 12 } }));
    const d = { ...open({ prsCreated: { status: 'partial', value: 14 } }), generatedAt: NEXT };
    expect(cell(publishDataset(d, AUTH, { previous: 'invalidated' }), 'prsCreated')).toEqual({
      status: 'partial',
      value: 14,
    });
    expect(cell(publishDataset(d, AUTH, { previous: prev }), 'prsCreated')).toEqual({
      status: 'partial',
      value: 12,
    });
  });
});

describe('F25: public origin relaxes only the small-count/overlap rules', () => {
  const withDay = () => {
    const d = base();
    d.granularity.day = 'available';
    d.periods = [
      {
        period: { granularity: 'day', date: '2026-01-10' },
        state: 'complete',
        metrics: { prsCreated: { status: 'observed', value: 2 } },
      },
      {
        period: { granularity: 'month', month: '2026-01' },
        state: 'complete',
        metrics: { prsCreated: { status: 'observed', value: 40 } },
      },
    ];
    return d;
  };
  const publish = (d: unknown, policy: object) =>
    publishDataset(d, AUTH, { previous: 'first-publication', policy: policy as never });
  it('private aggregates: the small day and its month are hidden; public origin: both stay visible', () => {
    const hidden = publish(withDay(), { minCount: 5 });
    expect(hidden.periods.map((p) => (p.metrics as any).prsCreated.status)).toEqual([
      'suppressed',
      'suppressed',
    ]);
    const open = publish(withDay(), { minCount: 5, publicOrigin: true });
    expect(open.periods.map((p) => (p.metrics as any).prsCreated.value)).toEqual([2, 40]);
  });
  it('does not relax structural protections: explicit suppression and relations still hold', () => {
    const d = withDay();
    (d.periods[0].metrics as any).linesAdded = { status: 'suppressed', value: null };
    (d.periods[0].metrics as any).linesRemoved = { status: 'observed', value: 50 };
    (d.periods[0].metrics as any).linesModified = { status: 'observed', value: 50 };
    const out = publish(d, { minCount: 5, publicOrigin: true });
    expect((out.periods[0]!.metrics as any).linesRemoved.status).toBe('suppressed'); // relation group
    expect(() => publish(d, { minCount: 5, publicOrigin: 'yes' })).toThrow(/POLICY_INVALID/);
  });

  it('A20.08 (10/12/2026): ownCountsAuthorized + officialPubliclyVerified publish own counts and lines without minCount/hold', () => {
    const REAL = { authorized: true };
    const mk = (commits: number, monthCommits: number, lines: number, official: number) => {
      const d = base();
      d.synthetic = false;
      d.dataScope = 'private-aggregates';
      d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
      d.periods = [
        {
          period: { granularity: 'month', month: '2026-01' },
          state: 'complete',
          metrics: {
            commitsObserved: { status: 'observed', value: monthCommits },
            officialContributions: { status: 'observed', value: official },
          },
        },
        {
          period: { granularity: 'rolling', asOf: d.generatedAt.slice(0, 10), days: 30 },
          state: 'partial',
          metrics: {
            commitsObserved: { status: 'partial', value: commits },
            officialContributions: { status: 'partial', value: official },
            linesAdded: { status: 'partial', value: lines },
            linesRemoved: { status: 'partial', value: 10 },
            linesModified: { status: 'partial', value: lines + 10 },
          },
        },
      ];
      return d;
    };

    const rk = periodKey({
      granularity: 'rolling',
      asOf: base().generatedAt.slice(0, 10),
      days: 30,
    });
    const ev = (commits: number, delta?: number) => ({
      contributors: new Map([
        [`${rk}|linesAdded`, commits],
        [`${rk}|linesRemoved`, commits],
        [`${rk}|linesModified`, commits],
      ]),
      ...(delta !== undefined && {
        deltaEvents: new Map([
          [`${rk}|linesAdded`, delta],
          [`${rk}|linesRemoved`, delta],
          [`${rk}|linesModified`, delta],
        ]),
      }),
    });

    const prev = publishDataset(mk(180, 2, 100, 3), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true, officialPubliclyVerified: true },
      evidence: ev(5),
    });
    expect(prev.periods[0]!.metrics.commitsObserved).toEqual({ status: 'observed', value: 2 });
    expect(prev.periods[0]!.metrics.officialContributions).toEqual({
      status: 'observed',
      value: 3,
    });
    expect(prev.periods[1]!.metrics.linesAdded).toEqual({ status: 'partial', value: 100 });

    // Increment of 1 large commit (+50,000 lines, deltaEvents=1) publishes immediately under 10/12/2026 policy.
    const next = publishDataset(mk(181, 2, 50100, 4), REAL, {
      previous: prev,
      policy: { minCount: 5, ownCountsAuthorized: true, officialPubliclyVerified: true },
      evidence: ev(6, 1),
    });
    expect(next.periods[1]!.metrics.commitsObserved).toEqual({ status: 'partial', value: 181 });
    expect(next.periods[1]!.metrics.officialContributions).toEqual({ status: 'partial', value: 4 });
    expect(next.periods[1]!.metrics.linesAdded).toEqual({ status: 'partial', value: 50100 });

    // Even 1 commit without evidence publishes when ownCountsAuthorized is true.
    const noEvidence = publishDataset(mk(180, 2, 50000, 3), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true, officialPubliclyVerified: true },
    });
    expect(noEvidence.periods[1]!.metrics.linesAdded).toEqual({ status: 'partial', value: 50000 });
    expect(noEvidence.periods[1]!.metrics.commitsObserved).toEqual({
      status: 'partial',
      value: 180,
    });

    // Without ownCountsAuthorized, lines and small counts still fail closed (and cohortMerged is stripped when prsCreated is suppressed).
    const withCohort = mk(180, 2, 50000, 3);
    (withCohort.periods[0]! as Record<string, unknown>)['cohortMerged'] = 1;
    (withCohort.periods[0]!.metrics as Record<string, unknown>)['prsCreated'] = {
      status: 'observed',
      value: 2,
    };
    const restricted = publishDataset(withCohort, REAL, {
      previous: 'first-publication',
      policy: { minCount: 5 },
    });
    expect(restricted.periods[0]!.metrics.prsCreated?.status).toBe('suppressed');
    expect(restricted.periods[0]!.cohortMerged).toBeUndefined();
    expect(restricted.periods[1]!.metrics.linesAdded?.status).toBe('suppressed');
    expect(restricted.periods[1]!.metrics.commitsObserved?.status).toBe('suppressed');

    // Recovery from a previously over-suppressed snapshot once ownCountsAuthorized is enabled.
    const overSuppressed = publishDataset(mk(180, 2, 100, 3), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5 },
      evidence: ev(5),
    });
    expect(overSuppressed.periods[1]!.metrics.commitsObserved?.status).toBe('suppressed');
    const recovered = publishDataset(mk(180, 2, 100, 3), REAL, {
      previous: overSuppressed,
      policy: { minCount: 5, ownCountsAuthorized: true, officialPubliclyVerified: true },
      evidence: ev(5, 0),
    });
    expect(recovered.periods[1]!.metrics.commitsObserved).toEqual({
      status: 'partial',
      value: 180,
    });
    expect(recovered.periods[1]!.metrics.officialContributions).toEqual({
      status: 'partial',
      value: 3,
    });
  });

  it('A19.7-R1: preserves explicit suppression & private daily record blocks while recovering eligible records', () => {
    const REAL = { authorized: true };
    const mkRec = (
      cellStatus: 'observed' | 'suppressed',
      recStatus: 'observed' | 'suppressed',
      recGran: 'month' | 'day',
    ) => {
      const d = base();
      d.synthetic = false;
      d.dataScope = 'private-aggregates';
      d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
      d.periods = [
        {
          period: { granularity: 'month', month: '2026-01' },
          state: 'complete',
          metrics: {
            commitsObserved:
              cellStatus === 'suppressed'
                ? { status: 'suppressed', value: null }
                : { status: 'observed', value: 3 },
          },
        },
      ];
      d.records = [
        {
          metric: 'commitsObserved',
          window: { kind: 'history' },
          granularity: recGran,
          status: recStatus,
          value: recStatus === 'suppressed' ? null : 3,
          periods: recStatus === 'suppressed' ? [] : [recGran === 'day' ? '2026-01-10' : '2026-01'],
          tieCount: recStatus === 'suppressed' ? 0 : 1,
          coverage: { from: '2026-01-01', to: '2026-01-31', complete: true },
        },
      ];
      return d;
    };

    // Explicit cell suppression -> overlapping month record must stay suppressed!
    const expCell = publishDataset(mkRec('suppressed', 'observed', 'month'), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(expCell.records[0]!.status).toBe('suppressed');

    // Private daily record when granularity.day === 'unavailable' -> must stay suppressed!
    const privDay = publishDataset(mkRec('observed', 'observed', 'day'), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(privDay.records[0]!.status).toBe('suppressed');

    // Previously suppressed eligible month record recovers once ownCountsAuthorized is true.
    const prevSup = publishDataset(mkRec('observed', 'observed', 'month'), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5 },
    });
    expect(prevSup.records[0]!.status).toBe('suppressed');
    const recov = publishDataset(mkRec('observed', 'observed', 'month'), REAL, {
      previous: prevSup,
      policy: { minCount: 5, ownCountsAuthorized: true },
    });
    expect(recov.records[0]).toMatchObject({ status: 'observed', value: 3 });
  });

  it('unlocks closed 0-commit month previously suppressed by overlap without unlocking 1..4-commit months', () => {
    const REAL = { authorized: true };
    const mkOverlap = (novLines: { status: 'zero' | 'suppressed'; value: number | null }) => {
      const d = base();
      d.synthetic = false;
      d.dataScope = 'private-aggregates';
      d.granularity = { day: 'unavailable', month: 'available', year: 'available' };
      d.periods = [
        {
          period: { granularity: 'month' as const, month: '2026-01' },
          state: 'complete' as const,
          metrics: {
            commitsObserved: { status: 'zero' as const, value: 0 },
            linesAdded: novLines,
          },
        },
        {
          period: {
            granularity: 'rolling' as const,
            days: 30 as const,
            asOf: d.generatedAt.slice(0, 10),
          },
          state: 'partial' as const,
          metrics: {
            commitsObserved: { status: 'partial' as const, value: 50 },
            linesAdded: { status: 'partial' as const, value: 1000 },
          },
        },
      ];
      return d;
    };
    const ev = {
      contributors: new Map([
        ['month:2026-01|linesAdded', 0],
        ['rolling:30:2026-02-05|linesAdded', 50],
      ]),
      deltaEvents: new Map([
        ['month:2026-01|linesAdded', 0],
        ['rolling:30:2026-02-05|linesAdded', 50],
      ]),
    };
    const prevSup = publishDataset(mkOverlap({ status: 'suppressed', value: null }), REAL, {
      previous: 'first-publication',
      policy: { minCount: 5, ownCountsAuthorized: true },
      evidence: ev,
    });
    const unlocked = publishDataset(mkOverlap({ status: 'zero', value: 0 }), REAL, {
      previous: prevSup,
      policy: { minCount: 5, ownCountsAuthorized: true },
      evidence: ev,
    });
    expect(unlocked.periods[0]!.metrics.linesAdded).toEqual({ status: 'zero', value: 0 });
    expect(unlocked.periods[1]!.metrics.linesAdded).toEqual({ status: 'partial', value: 1000 });
  });
});
