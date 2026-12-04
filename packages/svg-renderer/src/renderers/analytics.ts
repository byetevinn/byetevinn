import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { formatNumber, metricLabel, t, type Lang } from '@byetevinn/i18n';
import { card, clip, metricSvgIcon, svgClose, svgOpen, text } from '../layout/primitives.js';
import { findPeriod, show } from '../layout/values.js';
import type { Ctx } from '../themes/theme.js';
import { renderStatusBlock } from './status-block.js';
import { STATE_MARK } from './overview.js';

const SECTIONS: Array<[string, readonly MetricId[]]> = [
  [
    'activity',
    [
      'officialContributions',
      'commitsObserved',
      'activeDays',
      'currentStreak',
      'longestStreak',
      'avgCommitsPerActiveDay',
      'avgPrsPerWeek',
    ],
  ],
  [
    'delivery',
    [
      'prsCreated',
      'prsMergedAuthored',
      'issuesCreated',
      'issuesClosedAuthored',
      'issuesClosedByMe',
      'reviewsSubmitted',
      'mergeRate',
      'medianPrCycleSeconds',
      'medianIssueResolutionSeconds',
    ],
  ],
  [
    'code',
    [
      'linesAdded',
      'linesRemoved',
      'linesModified',
      'netGrowth',
      'rawVolume',
      'adjustedVolume',
      'excludedVolume',
    ],
  ],
];

const METRIC_ORDER: readonly MetricId[] = [
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'issuesCreated',
  'issuesClosedAuthored',
  'issuesClosedByMe',
  'linesAdded',
  'linesRemoved',
  'linesModified',
  'adjustedVolume',
  'longestStreak',
];
const GRANULARITY_ORDER: Record<string, number> = { day: 0, month: 1, year: 2 };

function selectRecords(records: PublicDataset['records']): PublicDataset['records'] {
  const rankMetric = (m: MetricId): number => {
    const idx = METRIC_ORDER.indexOf(m);
    return idx === -1 ? 999 : idx;
  };
  return [...records]
    .filter((r) => r.status !== 'unavailable')
    .sort((a, b) => {
      if (a.window.kind !== b.window.kind) return a.window.kind === 'history' ? -1 : 1;
      if (a.window.kind === 'year' && b.window.kind === 'year' && a.window.year !== b.window.year)
        return b.window.year - a.window.year;
      const ga = GRANULARITY_ORDER[a.granularity] ?? 9;
      const gb = GRANULARITY_ORDER[b.granularity] ?? 9;
      if (ga !== gb) return ga - gb;
      const ma = rankMetric(a.metric);
      const mb = rankMetric(b.metric);
      if (ma !== mb) return ma - mb;
      return (a.periods[0] ?? '').localeCompare(b.periods[0] ?? '');
    });
}

function yearlyPeriods(d: PublicDataset) {
  return d.periods
    .filter(
      (p): p is typeof p & { period: { granularity: 'year'; year: number } } =>
        p.period.granularity === 'year',
    )
    .sort((a, b) => b.period.year - a.period.year)
    .slice(0, 6);
}

/**
 * Detailed analytics over the collected history: indicators with their data state, annual history,
 * deterministic personal records (always labeled as collected history, never as career records),
 * the two language distributions (different units, kept apart), coverage and synchronization.
 */
export function renderAnalytics(d: PublicDataset, lang: Lang, c: Ctx): string {
  const W = 800;
  const history = findPeriod(d, (p) => p.granularity === 'history');
  const years = yearlyPeriods(d);
  const rows = SECTIONS.reduce((a, [, ids]) => a + ids.length, 0);
  const records = selectRecords(d.records);
  const langs = (basis: string) => d.languages.filter((l) => l.basis === basis);
  const yearBlockH = years.length > 0 ? 34 + years.length * 20 + 12 : 0;
  const H =
    130 +
    rows * 20 +
    SECTIONS.length * 34 +
    yearBlockH +
    60 +
    Math.max(1, records.length) * 20 +
    40 +
    (Math.max(1, langs('repository-bytes').length) +
      Math.max(1, langs('observed-changes').length)) *
      20 +
    200;
  let out = svgOpen(W, H, t(lang, 'svg.analytics'), t(lang, 'svg.alt.analytics'), c, 'an');
  let y = 36;
  out += text(24, y, t(lang, 'svg.analytics'), c, { size: 20, weight: 700 });
  if (d.synthetic)
    out += text(W - 24, y, t(lang, 'app.preview'), c, {
      size: 11,
      anchor: 'end',
      fill: c.p.warning,
    });
  y += 14;
  for (const [key, ids] of SECTIONS) {
    y += 26;
    out += text(24, y, t(lang, `svg.section.${key}`), c, { size: 13, weight: 600 });
    y += 8;
    out += card(24, y, W - 48, ids.length * 20 + 12, c);
    ids.forEach((id, i) => {
      const v = show(lang, id, history?.metrics[id]);
      const ry = y + 24 + i * 20;
      out += metricSvgIcon(id, 38, ry - 10, 12, c);
      out += text(56, ry, clip(metricLabel(lang, id), 44), c, { size: 12, muted: true });
      out += text(W - 40, ry, `${STATE_MARK[v.kind] ? STATE_MARK[v.kind] + ' ' : ''}${v.text}`, c, {
        size: 13,
        weight: 600,
        anchor: 'end',
      });
    });
    y += ids.length * 20 + 12;
  }
  if (years.length > 0) {
    y += 26;
    out += text(24, y, t(lang, 'svg.section.yearly'), c, { size: 13, weight: 600 });
    y += 8;
    out += card(24, y, W - 48, years.length * 20 + 12, c);
    years.forEach((yp, i) => {
      const ry = y + 24 + i * 20;
      const cm = show(lang, 'commitsObserved', yp.metrics.commitsObserved).text;
      const pr = show(lang, 'prsMergedAuthored', yp.metrics.prsMergedAuthored).text;
      const adj = show(lang, 'adjustedVolume', yp.metrics.adjustedVolume).text;
      const mark = yp.state === 'partial' ? ' ◐' : '';
      out += text(40, ry, `${yp.period.year}${mark}`, c, { size: 12, muted: true });
      out += text(W - 40, ry, `${cm} · ${pr} PRs · ${adj}`, c, {
        size: 12,
        weight: 600,
        anchor: 'end',
      });
    });
    y += years.length * 20 + 12;
  }
  y += 26;
  out += text(24, y, t(lang, 'svg.section.records'), c, { size: 13, weight: 600 });
  y += 8;
  out += card(24, y, W - 48, Math.max(1, records.length) * 20 + 12, c);
  if (records.length === 0)
    out += text(40, y + 24, t(lang, 'chart.noData'), c, { size: 12, muted: true });
  records.forEach((r, i) => {
    const ry = y + 24 + i * 20;
    const label =
      r.status === 'suppressed'
        ? '•••'
        : r.value === null
          ? t(lang, 'svg.unavailable')
          : `${r.status === 'incomplete' ? '≥ ' : ''}${formatNumber(lang, r.value)}`;
    const when =
      r.periods.length > 0
        ? `${r.periods[0]}${r.tieCount > 1 ? ` (+${r.tieCount - 1} ${t(lang, 'records.ties')})` : ''}`
        : '';
    const scope = r.window.kind === 'year' ? `${r.window.year} · ` : '';
    out += text(40, ry, clip(`${scope}${metricLabel(lang, r.metric)} · ${r.granularity}`, 42), c, {
      size: 12,
      muted: true,
    });
    out += text(W - 40, ry, clip(`${label}  ${when}`, 46), c, {
      size: 12,
      weight: 600,
      anchor: 'end',
    });
  });
  y += Math.max(1, records.length) * 20 + 12;
  for (const [basis, key] of [
    ['repository-bytes', 'languages.repository'],
    ['observed-changes', 'languages.changes'],
  ] as const) {
    y += 26;
    out += text(24, y, t(lang, key), c, { size: 13, weight: 600 });
    const list = langs(basis);
    y += 8;
    out += card(24, y, W - 48, Math.max(1, list.length) * 20 + 12, c);
    if (list.length === 0)
      out += text(40, y + 24, t(lang, 'svg.unavailable'), c, { size: 12, muted: true });
    list.forEach((l, i) => {
      const ry = y + 24 + i * 20;
      out += text(40, ry, l.language, c, { size: 12, muted: true });
      out += `<rect x="190" y="${ry - 10}" width="${(l.percent / 100) * 420}" height="10" rx="2" fill="${c.p.accent}"/>`;
      out += text(W - 40, ry, `${formatNumber(lang, l.percent, 1)}%`, c, {
        size: 12,
        anchor: 'end',
      });
    });
    y += Math.max(1, list.length) * 20 + 12;
  }
  y += 20;
  out += text(24, y, t(lang, 'languages.note'), c, { size: 10, muted: true });
  y += 26;
  out += renderStatusBlock(d, lang, c, y);
  return out + svgClose;
}
