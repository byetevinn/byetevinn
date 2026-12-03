import type { PublicDataset } from '@byetevinn/contracts';
import { formatTimestamp, t, type Lang } from '@byetevinn/i18n';
import { card, clip, text } from '../layout/primitives.js';
import type { Ctx } from '../themes/theme.js';

/**
 * Sync status and coverage as an SVG fragment drawn at `y` (width 800 canvas): separates the last
 * fully successful query, partial attempts and data changes. The 5-minute interval is a target only.
 */
export function renderStatusBlock(d: PublicDataset, lang: Lang, c: Ctx, y: number): string {
  const s = d.sync;
  const when = (iso: string | null): string =>
    iso ? formatTimestamp(lang, iso) : t(lang, 'svg.unavailable');
  let out = card(24, y, 752, 150, c);
  const color = s.state === 'ok' ? c.p.accent : s.state === 'partial' ? c.p.warning : c.p.danger;
  out += `<circle cx="44" cy="${y + 26}" r="6" fill="${color}"/>`;
  out += text(58, y + 31, `${s.state === 'partial' ? '◐ ' : ''}${t(lang, `sync.${s.state}`)}`, c, {
    size: 14,
    weight: 600,
  });
  out += text(40, y + 54, clip(`${t(lang, 'sync.lastFull')}: ${when(s.lastFullSyncAt)}`, 90), c, {
    size: 11,
    muted: true,
  });
  out += text(40, y + 70, clip(`${t(lang, 'sync.lastChange')}: ${when(s.lastChangeAt)}`, 90), c, {
    size: 11,
    muted: true,
  });
  out += text(40, y + 86, clip(t(lang, 'sync.target'), 100), c, { size: 10, muted: true });
  d.coverage.slice(0, 4).forEach((cv, i) => {
    out += text(
      40,
      y + 106 + i * 12,
      clip(
        `${cv.source}: ${t(lang, `coverage.${cv.status}`)}${cv.from ? ` ${cv.from}→${cv.to}` : ''}${cv.limits.length ? ' · ' + cv.limits.map((l) => t(lang, `limit.${l}`)).join(', ') : ''}`,
        110,
      ),
      c,
      { size: 10, muted: true },
    );
  });
  return out;
}
