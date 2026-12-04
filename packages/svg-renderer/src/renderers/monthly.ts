import type { PublicDataset } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { formatNumber, t, type Lang } from '@byetevinn/i18n';
import { card, clip, e, n, svgClose, svgOpen, text } from '../layout/primitives.js';
import type { Ctx } from '../themes/theme.js';

type Cell = {
  month: string;
  created: number | null;
  merged: number | null;
  partial: boolean;
  kinds: [string, string];
};

function cells(d: PublicDataset): Cell[] {
  return d.periods
    .filter((p) => p.period.granularity === 'month' && p.state !== 'future')
    .map((p) => {
      const get = (id: 'prsCreated' | 'prsMergedAuthored'): [number | null, string] => {
        const v = p.metrics[id];
        return [v && typeof v.value === 'number' ? v.value : null, v?.status ?? 'unavailable'];
      };
      const [a, ka] = get('prsCreated');
      const [b, kb] = get('prsMergedAuthored');
      return {
        month: (p.period as { month: string }).month,
        created: a,
        merged: b,
        partial: p.state === 'partial',
        kinds: [ka, kb] as [string, string],
      };
    })
    .sort((x, y) => (x.month < y.month ? -1 : 1))
    .slice(-12);
}

/** Monthly PRs created x merged. Unavailable/suppressed months get a marker, never a zero-height bar. */
export function renderMonthly(d: PublicDataset, lang: Lang, c: Ctx): string {
  const W = 800;
  const H = 320;
  const data = cells(d);
  const title = t(lang, 'svg.monthlyPrs');
  const cov = d.coverage.find((x) => x.source === 'prs');
  let out = svgOpen(W, H, title, t(lang, 'svg.alt.monthly'), c, 'mo', '');
  out += `<defs><pattern id="mo-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="${c.p.surface}"/><line x1="0" y1="0" x2="0" y2="6" stroke="${c.p.textMuted}" stroke-width="2"/></pattern></defs>`;
  out += text(24, 34, title, c, { size: 18, weight: 600 });
  if (d.synthetic)
    out += text(W - 24, 34, t(lang, 'app.preview'), c, {
      size: 11,
      anchor: 'end',
      fill: c.p.warning,
    });
  const span =
    data.length > 0 ? `${data[0]!.month} → ${data.at(-1)!.month}` : t(lang, 'svg.unavailable');
  const covText = cov
    ? `${t(lang, `coverage.${cov.status}`)}${cov.limits.length ? ' · ' + cov.limits.map((l) => t(lang, `limit.${l}`)).join(', ') : ''}`
    : t(lang, 'coverage.unavailable');
  out += text(24, 54, clip(`${span} · ${t(lang, 'coverage.title')}: ${covText}`, 110), c, {
    size: 11,
    muted: true,
  });
  out += card(24, 66, W - 48, 210, c);
  const max = Math.max(1, ...data.flatMap((x) => [x.created ?? 0, x.merged ?? 0]));
  const x0 = 56;
  const base = 250;
  const plotH = 150;
  const slot = data.length > 0 ? (W - 48 - 56) / data.length : 1;
  out += text(40, 92, formatNumber(lang, max), c, { size: 10, muted: true, anchor: 'start' });
  for (const frac of [0.25, 0.5, 0.75, 1]) {
    const gy = base - frac * plotH;
    out += `<line x1="${x0}" y1="${n(gy)}" x2="${W - 40}" y2="${n(gy)}" stroke="${c.p.border}" stroke-dasharray="3 3" opacity="0.55"/>`;
  }
  out += `<line x1="${x0}" y1="${base}" x2="${W - 40}" y2="${base}" stroke="${c.p.border}"/>`;
  const createdColor = metricSemanticColor('prsCreated', c.theme);
  const mergedColor = metricSemanticColor('prsMergedAuthored', c.theme);
  data.forEach((m, i) => {
    const cx = x0 + i * slot;
    const bw = Math.max(4, slot / 2 - 5);
    (
      [
        [m.created, createdColor, m.kinds[0]],
        [m.merged, mergedColor, m.kinds[1]],
      ] as const
    ).forEach(([val, color, kind], k) => {
      const x = cx + 4 + k * (bw + 2);
      if (val === null) {
        out += text(x + bw / 2, base - 6, kind === 'suppressed' ? '•••' : '∅', c, {
          size: 10,
          muted: true,
          anchor: 'middle',
        });
        return;
      }
      const h = (val / max) * plotH;
      out += `<rect x="${n(x)}" y="${n(base - h)}" width="${n(bw)}" height="${n(h)}" rx="2" fill="${m.partial ? 'url(#mo-hatch)' : color}" stroke="${color}"><title>${e(`${m.month}: ${formatNumber(lang, val)}`)}</title></rect>`;
    });
    out += text(cx + slot / 2 - 2, base + 14, m.month.slice(2), c, {
      size: 9,
      muted: true,
      anchor: 'middle',
    });
  });
  if (data.length === 0)
    out += text(W / 2, 170, t(lang, 'chart.noData'), c, {
      size: 13,
      muted: true,
      anchor: 'middle',
    });
  const ly = 302;
  out +=
    `<rect x="24" y="${ly - 9}" width="10" height="10" fill="${createdColor}"/>` +
    text(40, ly, t(lang, 'svg.created'), c, { size: 11 });
  out +=
    `<rect x="110" y="${ly - 9}" width="10" height="10" fill="${mergedColor}"/>` +
    text(126, ly, t(lang, 'svg.merged'), c, { size: 11 });
  out +=
    `<rect x="200" y="${ly - 9}" width="10" height="10" fill="url(#mo-hatch)" stroke="${c.p.textMuted}"/>` +
    text(216, ly, t(lang, 'svg.partialMonth'), c, { size: 11 });
  return out + svgClose;
}
