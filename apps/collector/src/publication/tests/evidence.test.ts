import { describe, expect, it } from 'vitest';
import { periodKey } from '@byetevinn/contracts';
import { buildFrom, type DayState } from '@byetevinn/metrics';
import { publishDataset } from '@byetevinn/privacy';
import {
  alignEvidenceToApproved,
  buildCodeVolumeEvidence,
  type CodeEventRef,
} from '../evidence.js';

function makeState(commitsWithCode: number, linesAdded: number): DayState {
  return new Map([
    [
      '2026-02-05',
      {
        official: 0,
        commits: commitsWithCode,
        commitsWithCode,
        code: { rawAdded: linesAdded, rawRemoved: 20, adjAdded: linesAdded, adjRemoved: 20 },
        prsCreated: 0,
        prsMergedAuthored: 0,
        prsMergedByMe: 0,
        prsClosedUnmerged: 0,
        issuesCreated: 0,
        issuesClosedAuthored: 0,
        issuesClosedByMe: 0,
        reviews: 0,
        cohortMerged: 0,
        cycles: [],
        issueCycles: [],
        langLines: {},
        unclassifiedLines: 0,
        active: true,
      },
    ],
  ]);
}

function monthDataset(state: DayState) {
  return buildFrom(
    {
      events: [],
      disclosed: new Set<string>(),
      coverage: [{ source: 'commits', status: 'complete', from: '2026-02-01', to: '2026-03-10' }],
      generatedAt: '2026-03-10T15:00:00Z',
      methodologyVersion: 'v1',
      sync: {
        state: 'ok',
        lastAttemptAt: '2026-03-10T00:00:00Z',
        lastPartialSyncAt: null,
        lastFullSyncAt: '2026-03-10T00:00:00Z',
        lastChangeAt: '2026-03-10T00:00:00Z',
        lastFullReconcileAt: '2026-03-10T00:00:00Z',
      },
      languages: [],
      synthetic: false,
      allMonths: true,
    },
    state,
  ).dataset;
}

function makeCodeRefs(n: number, digestPrefix = 'd'): Array<CodeEventRef & { id: string }> {
  return Array.from({ length: n }, (_, i) => ({
    id: `c-${i + 1}`,
    day: '2026-02-05',
    digest: `${digestPrefix}-${i + 1}`,
  }));
}

describe('buildCodeVolumeEvidence (per-event deltaEvents)', () => {
  const pk = periodKey({ granularity: 'month', month: '2026-02' });

  it('holds when < 5 distinct code events changed even if total line delta is huge', () => {
    const prevRefs = makeCodeRefs(6, 'old');
    const prevState = makeState(6, 100);
    const prevDs = monthDataset(prevState);
    const first = buildCodeVolumeEvidence(prevDs, prevState, null, prevRefs);
    const prevApproved = publishDataset(
      prevDs,
      { authorized: true },
      { previous: 'first-publication', evidence: first.suppression },
    );

    const nextRefs = [...prevRefs.slice(0, 5), { id: 'c-6', day: '2026-02-05', digest: 'new-6' }];
    const nextState = makeState(6, 5000);
    const nextDs = monthDataset(nextState);
    const second = buildCodeVolumeEvidence(nextDs, nextState, first.persisted, nextRefs);
    expect(second.suppression.deltaEvents?.get(`${pk}|linesAdded`)).toBe(1);

    const out = publishDataset(
      nextDs,
      { authorized: true },
      { previous: prevApproved, evidence: second.suppression },
    );
    const monthRec = out.periods.find((p) => periodKey(p.period) === pk);
    expect(monthRec?.metrics.linesAdded?.value).toBe(100);
    expect(monthRec?.metrics.linesAdded?.status).toBe('observed');
  });

  it('releases when >= 5 distinct code events changed', () => {
    const prevRefs = makeCodeRefs(6, 'old');
    const prevState = makeState(6, 100);
    const prevDs = monthDataset(prevState);
    const first = buildCodeVolumeEvidence(prevDs, prevState, null, prevRefs);
    const prevApproved = publishDataset(
      prevDs,
      { authorized: true },
      { previous: 'first-publication', evidence: first.suppression },
    );

    const nextRefs = [
      ...prevRefs.slice(0, 1),
      ...makeCodeRefs(5, 'new').map((r, i) => ({ ...r, id: `c-${i + 2}` })),
    ];
    const nextState = makeState(6, 250);
    const nextDs = monthDataset(nextState);
    const second = buildCodeVolumeEvidence(nextDs, nextState, first.persisted, nextRefs);
    expect(second.suppression.deltaEvents?.get(`${pk}|linesAdded`)).toBe(5);

    const out = publishDataset(
      nextDs,
      { authorized: true },
      { previous: prevApproved, evidence: second.suppression },
    );
    const monthRec = out.periods.find((p) => periodKey(p.period) === pk);
    expect(monthRec?.metrics.linesAdded?.value).toBe(250);
    expect(monthRec?.metrics.linesAdded?.status).toBe('observed');
  });

  it('aligns persisted evidence to effectively approved values without storing suppressed candidates', () => {
    const state = makeState(2, 500);
    const ds = monthDataset(state);
    const ev = buildCodeVolumeEvidence(ds, state, null, makeCodeRefs(2, 'init'));
    const approved = publishDataset(
      ds,
      { authorized: true },
      { previous: 'first-publication', evidence: ev.suppression },
    );
    const aligned = alignEvidenceToApproved(ev.persisted, approved);
    // Count < 5 suppresses code volume in approved -> must not persist candidate value 500
    expect(aligned.values[`${pk}|linesAdded`]).toBeUndefined();
    expect(aligned.contributors[`${pk}|linesAdded`]).toBeUndefined();
  });
});
