import type { MetricId, PublicDataset } from '@byetevinn/contracts';
import { formatTimestamp, metricLabel, t, type Lang } from '@byetevinn/i18n';
import { card, clip, metricSvgIcon, svgClose, svgOpen, text } from '../layout/primitives.js';
import { rolling, show } from '../layout/values.js';
import type { Ctx } from '../themes/theme.js';

/** The four compact indicators of the profile README (commits, PRs created, authored PRs merged, active days). */
export const OVERVIEW_METRICS: readonly MetricId[] = [
  'commitsObserved',
  'prsCreated',
  'prsMergedAuthored',
  'activeDays',
];

/** Short non-color marker so state never depends on color alone. */
export const STATE_MARK: Record<string, string> = {
  observed: '',
  zero: '',
  partial: '◐',
  incomplete: '≥',
  unavailable: '∅',
  suppressed: '•••',
  future: '…',
  missing: '∅',
};

export function renderOverview(d: PublicDataset, lang: Lang, c: Ctx): string {
  const W = 800;
  const H = 188;
  const period = rolling(d, 30);
  const title = t(lang, 'svg.overview');
  let out = svgOpen(
    W,
    H,
    `${t(lang, 'app.title')} — ${title}`,
    t(lang, 'svg.alt.overview'),
    c,
    'ov',
  );
  out += text(24, 34, title, c, { size: 18, weight: 600 });
  if (d.synthetic)
    out += text(W - 24, 34, t(lang, 'app.preview'), c, {
      size: 11,
      anchor: 'end',
      fill: c.p.warning,
    });
  const w = (W - 24 * 2 - 12 * 3) / 4;
  OVERVIEW_METRICS.forEach((id, i) => {
    const x = 24 + i * (w + 12);
    const v = show(lang, id, period?.metrics[id]);
    out += card(x, 52, w, 88, c);
    out += metricSvgIcon(id, x + 14, 65, 13, c);
    out += text(x + 31, 76, clip(metricLabel(lang, id), 19), c, { size: 12, muted: true });
    out += text(x + 14, 112, v.text, c, { size: 28, weight: 700 });
    const mark = STATE_MARK[v.kind] || (v.kind === 'observed' ? '●' : v.kind === 'zero' ? '○' : '');
    const label =
      v.kind === 'observed' || v.kind === 'zero'
        ? ''
        : t(lang, `status.${v.kind === 'missing' ? 'unavailable' : v.kind}`);
    if (mark && (v.kind === 'observed' || v.kind === 'zero')) {
      out += text(x + w - 14, 76, mark, c, {
        size: 10,
        anchor: 'end',
        fill: v.kind === 'observed' ? c.p.accent : c.p.textMuted,
      });
    }
    if (label)
      out += text(x + 14, 130, clip(`${mark} ${label}`.trim(), 30), c, { size: 10, muted: true });
  });
  const last = d.sync.lastFullSyncAt;
  const sync = t(lang, `sync.${d.sync.state}`);
  out += text(
    24,
    166,
    `${t(lang, 'sync.lastFull')}: ${last ? formatTimestamp(lang, last) : t(lang, 'svg.unavailable')} · ${sync}`,
    c,
    { size: 11, muted: true },
  );
  return out + svgClose;
}
