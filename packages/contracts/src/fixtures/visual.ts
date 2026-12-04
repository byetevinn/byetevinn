import { addDays, SCHEMA_VERSION, type PeriodRecord, type PublicDataset } from '../index.js';
import { buildMetrics, maxRecord, sumFromChildren, supp, zero } from './visual-helpers.js';

function buildMonths(days: readonly PeriodRecord[]): PeriodRecord[] {
  const out: PeriodRecord[] = [];
  const specs: Array<[number, number]> = [];
  for (let y = 2024; y <= 2025; y++) for (let m = 1; m <= 12; m++) specs.push([y, m]);
  specs.push([2026, 1]);

  specs.forEach(([y, m], idx) => {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    const monthDays = days.filter(
      (d) => d.period.granularity === 'day' && d.period.date.startsWith(`${ym}-`),
    );
    const expectedDays = new Date(Date.UTC(y, m, 0)).getUTCDate();
    if (monthDays.length === expectedDays) {
      out.push({
        period: { granularity: 'month', month: ym },
        state: 'complete',
        metrics: sumFromChildren(monthDays, 'complete', expectedDays),
      });
      return;
    }
    const wave = (idx * 7 + 3) % 11;
    const commits = 34 + wave * 4 + (y === 2025 ? 10 : 0);
    const prs = 7 + (idx % 6);
    const merged = Math.max(4, prs - (idx % 3 === 0 ? 1 : 2));
    const issuesC = idx === 4 ? 0 : 2 + (idx % 4);
    const issuesCl = idx === 4 ? 0 : 1 + (idx % 3);
    const reviews: number | null = idx < 5 ? null : idx === 14 ? -1 : 9 + (idx % 7);
    const added = 1100 + wave * 180;
    const removed = idx === 9 ? added + 240 : 420 + ((idx * 5) % 9) * 85;
    out.push({
      period: { granularity: 'month', month: ym },
      state: 'complete',
      metrics: buildMetrics(
        commits,
        prs,
        merged,
        issuesC,
        issuesCl,
        reviews,
        added,
        removed,
        180 + idx * 12,
        14 + (idx % 9),
        30,
        'complete',
      ),
    });
  });

  out.push({
    period: { granularity: 'month', month: '2026-02' },
    state: 'partial',
    metrics: buildMetrics(11, 3, 2, 1, 1, 4, 340, 120, 45, 4, 5, 'partial'),
  });
  out.push({
    period: { granularity: 'month', month: '2026-03' },
    state: 'future',
    metrics: {
      commitsObserved: { status: 'future', value: null },
      prsCreated: { status: 'future', value: null },
    },
  });
  return out;
}

function buildDays(): PeriodRecord[] {
  const out: PeriodRecord[] = [];
  const start = '2025-10-20';
  for (let i = 0; i < 108; i++) {
    const date = addDays(start, i);
    if (i === 5) {
      out.push({
        period: { granularity: 'day', date },
        state: 'complete',
        metrics: { officialContributions: supp, commitsObserved: supp, activeDays: zero },
      });
      continue;
    }
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const isOff = dow === 0 || (dow === 6 && i % 3 !== 0);
    const commits = isOff ? 0 : 1 + ((i * 5 + 2) % 6);
    const prs = isOff || i % 4 !== 0 ? 0 : 1 + (i % 2);
    const merged = prs > 0 && i % 8 === 0 ? 1 : 0;
    const reviews = isOff || i % 3 !== 0 ? 0 : 1;
    out.push({
      period: { granularity: 'day', date },
      state: 'complete',
      metrics: buildMetrics(
        commits,
        prs,
        merged,
        i % 15 === 0 && !isOff ? 1 : 0,
        i % 18 === 0 && !isOff ? 1 : 0,
        reviews,
        commits * 42,
        commits * 18,
        isOff ? 0 : 12,
        commits > 0 ? 1 : 0,
        1,
        'complete',
        false,
      ),
    });
  }
  return out;
}

/** Rich deterministic SYNTHETIC dataset for visual preview, dashboard dev and preview SVGs. */
export function visualPreviewDataset(): PublicDataset {
  const days = buildDays();
  const months = buildMonths(days);
  const ofYear = (y: string) =>
    months.filter((m) => m.period.granularity === 'month' && m.period.month.startsWith(`${y}-`));
  const last30Days = days.slice(-30);
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: '2026-02-05T12:00:00Z',
    methodologyVersion: 'm1',
    synthetic: true,
    dataScope: 'synthetic',
    granularity: { day: 'available', month: 'available', year: 'available' },
    displayTimezone: 'America/Sao_Paulo',
    sync: {
      state: 'ok',
      lastAttemptAt: '2026-02-05T11:58:00Z',
      lastPartialSyncAt: null,
      lastFullSyncAt: '2026-02-05T11:58:00Z',
      lastChangeAt: '2026-02-05T11:00:00Z',
      lastFullReconcileAt: '2026-02-05T03:17:00Z',
    },
    coverage: [
      { source: 'official', status: 'complete', from: '2024-01-01', to: '2026-02-04', limits: [] },
      { source: 'commits', status: 'complete', from: '2024-01-01', to: '2026-02-04', limits: [] },
      { source: 'prs', status: 'complete', from: '2024-01-01', to: '2026-02-04', limits: [] },
      { source: 'issues', status: 'complete', from: '2024-01-01', to: '2026-02-04', limits: [] },
      {
        source: 'reviews',
        status: 'partial',
        from: '2024-06-01',
        to: '2026-02-04',
        limits: ['default-branch-only'],
      },
      { source: 'languages', status: 'complete', from: '2024-01-01', to: '2026-02-04', limits: [] },
    ],
    periods: [
      {
        period: { granularity: 'year', year: 2024 },
        state: 'complete',
        metrics: sumFromChildren(ofYear('2024'), 'complete', 366),
      },
      {
        period: { granularity: 'year', year: 2025 },
        state: 'complete',
        metrics: sumFromChildren(ofYear('2025'), 'complete', 365),
      },
      {
        period: { granularity: 'year', year: 2026 },
        state: 'partial',
        metrics: sumFromChildren(ofYear('2026'), 'partial', 35),
      },
      {
        period: { granularity: 'rolling', days: 30, asOf: '2026-02-04' },
        state: 'complete',
        metrics: sumFromChildren(last30Days, 'complete', 30),
      },
      {
        period: { granularity: 'rolling', days: 365, asOf: '2026-02-04' },
        state: 'complete',
        metrics: buildMetrics(724, 120, 99, 45, 39, 150, 25100, 11050, 3180, 241, 365, 'complete'),
      },
      ...months,
      ...days,
    ],
    records: [
      maxRecord(days, 'commitsObserved', 'day'),
      maxRecord(months, 'prsCreated', 'month'),
      maxRecord(months, 'linesModified', 'month'),
      maxRecord(months, 'linesAdded', 'month'),
    ],
    languages: [
      { basis: 'repository-bytes', language: 'TypeScript', percent: 62.4 },
      { basis: 'repository-bytes', language: 'Python', percent: 18.7 },
      { basis: 'repository-bytes', language: 'Shell', percent: 9.8 },
      { basis: 'repository-bytes', language: 'CSS', percent: 5.6 },
      { basis: 'repository-bytes', language: 'HTML', percent: 3.5 },
      { basis: 'observed-changes', language: 'TypeScript', percent: 71.2 },
      { basis: 'observed-changes', language: 'Python', percent: 16.4 },
      { basis: 'observed-changes', language: 'CSS', percent: 7.9 },
      { basis: 'observed-changes', language: 'Shell', percent: 4.5 },
    ],
  };
}
