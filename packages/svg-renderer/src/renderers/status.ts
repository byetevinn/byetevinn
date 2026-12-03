import type { PublicDataset } from '@byetevinn/contracts';
import { t, type Lang } from '@byetevinn/i18n';
import { svgClose, svgOpen } from '../layout/primitives.js';
import type { Ctx } from '../themes/theme.js';
import { renderStatusBlock } from './status-block.js';

/** Stand-alone sync status badge (same block the analytics page embeds). */
export function renderStatus(d: PublicDataset, lang: Lang, c: Ctx): string {
  return (
    svgOpen(800, 194, t(lang, 'svg.alt.status'), t(lang, `sync.${d.sync.state}`), c, 'st') +
    renderStatusBlock(d, lang, c, 20) +
    svgClose
  );
}
