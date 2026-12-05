import type { MetricId } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import { tr, type Lang } from '../../shared/i18n/i18n.js';
import type { MetricUnit, PanelId } from '../../shared/data/metric-groups.js';

/** Title of a grouped chart (its scale family); never a "total": nothing is ever summed. */
export const panelTitle = (lang: Lang, panel: PanelId): string =>
  tr(lang, panel.startsWith('unit:') ? `unit.${panel.slice(5)}` : `panel.${panel}`);

/** Unit shown next to values and on the Y axis. */
export const unitLabel = (lang: Lang, unit: MetricUnit): string => tr(lang, `unit.${unit}`);

const POOL: readonly MetricId[] = [
  'officialContributions',
  'commitsObserved',
  'prsMergedAuthored',
  'prsClosedUnmerged',
  'reviewsSubmitted',
  'rawVolume',
  'excludedVolume',
  'longestStreak',
];

/**
 * Colour of each series of one chart: the metric's semantic colour, except that a colour already used
 * by another series of the same chart is swapped for a free one from the design palette, so two series
 * are never told apart by the legend text alone. A/B stays distinguishable by solid vs dashed.
 */
export function seriesColors(ids: readonly MetricId[], theme: 'light' | 'dark'): string[] {
  const pool = Array.from(new Set(POOL.map((id) => metricSemanticColor(id, theme))));
  const used = new Set<string>();
  return ids.map((id) => {
    const own = metricSemanticColor(id, theme);
    const pick = used.has(own) ? (pool.find((c) => !used.has(c)) ?? own) : own;
    used.add(pick);
    return pick;
  });
}

/** Y axis name: a generic count for work counts (mixed count units), the unit otherwise. Short on purpose. */
export const axisName = (lang: Lang, panel: PanelId, unit: MetricUnit): string =>
  ['counts', 'activity', 'pull_requests', 'issues'].includes(panel)
    ? tr(lang, 'axis.count')
    : unitLabel(lang, unit);
