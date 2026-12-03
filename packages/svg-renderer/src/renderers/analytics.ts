import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { formatNumber, metricLabel, t, type Lang } from '@byetevinn/i18n';
import { card, clip, svgClose, svgOpen, text } from '../layout/primitives.js';
import { findPeriod, show } from '../layout/values.js';
import type { Ctx } from '../themes/theme.js';
import { renderStatusBlock } from './status-block.js';
import { STATE_MARK } from './overview.js';

const SECTIONS: Array<[string, readonly MetricId[]]> = [
  [
    'activity',
    ['activeDays', 'currentStreak', 'longestStreak', 'avgCommitsPerActiveDay', 'avgPrsPerWeek'],
  ],
  [
    'delivery',
    [
      'prsCreated',
      'prsMergedAuthored',
      'mergeRate',
      'medianPrCycleSeconds',
      'medianIssueResolutionSeconds',
    ],
  ],
  [
    'code',
    ['linesAdded', 'linesRemoved', 'netGrowth', 'rawVolume', 'adjustedVolume', 'excludedVolume'],
  ],
];

/**
 * Detailed analytics over the collected history: indicators with their data state, personal records
 * (always labeled as collected history, never as career records), the two language distributions
 * (different units, kept apart), coverage and synchronization.
 */
export function renderAnalytics(d: PublicDataset, lang: Lang, c: Ctx): string {
  const W = 800;
  const history = findPeriod(d, (p) => p.granularity === 'history');
  const rows = SECTIONS.reduce((a, [, ids]) => a + ids.length, 0);
  const records = d.records
    .filter(
      (r) => r.window.kind === 'history' && r.granularity !== 'year' && r.status !== 'unavailable',
    )
    .slice(0, 8);
  const langs = (basis: string) => d.languages.filter((l) => l.basis === basis);
  const H =
    130 +
    rows * 20 +
    SECTIONS.length * 34 +
    60 +
    records.length * 20 +
    40 +
    (langs('repository-bytes').length + langs('observed-changes').length) * 20 +
    180;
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
      out += text(40, ry, clip(metricLabel(lang, id), 46), c, { size: 12, muted: true });
      out += text(W - 40, ry, `${STATE_MARK[v.kind] ? STATE_MARK[v.kind] + ' ' : ''}${v.text}`, c, {
        size: 13,
        weight: 600,
        anchor: 'end',
      });
    });
    y += ids.length * 20 + 12;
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
    out += text(40, ry, clip(`${metricLabel(lang, r.metric)} · ${r.granularity}`, 40), c, {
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
