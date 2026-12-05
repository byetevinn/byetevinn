import type { MetricId } from '@byetevinn/contracts';
import { metricSemanticColor } from '@byetevinn/design';
import type { ChartPref } from '../../app/providers/AppContext.js';
import { ComparisonChart, type ChartSeries } from '../../shared/charts/ComparisonChart.js';
import { TimeSeriesChart } from '../../shared/charts/TimeSeriesChart.js';
import { metricLabel, type Lang } from '../../shared/i18n/i18n.js';
import { unitOf, type GroupMode, type LayoutGroup } from '../../shared/data/metric-groups.js';
import { GroupNote } from './GroupNote.js';
import { axisName, panelTitle, seriesColors, unitLabel } from './group-labels.js';
import { SeriesStatsPanel } from './SeriesStatsPanel.js';
import type { SelectionSeries } from './multi-comparison.js';

interface Props {
  lang: Lang;
  groups: readonly LayoutGroup<SelectionSeries>[];
  mode: GroupMode;
  unavailable: readonly MetricId[];
  chart: ChartPref;
  theme: 'light' | 'dark';
  onChartTypeChange: (next: ChartPref) => void;
}

/**
 * Several metrics WITHOUT A/B over one range. Separate: one chart per metric. Grouped: the individual
 * series of one scale family on a common date axis. Each metric keeps its own totals; nothing is summed.
 */
export function SelectionSection({
  lang,
  groups,
  mode,
  unavailable,
  chart,
  theme,
  onChartTypeChange,
}: Props) {
  return (
    <div className="space-y-4">
      <GroupNote lang={lang} mode={mode} unavailable={unavailable} />
      {groups.map((g) => {
        const first = g.items[0]!;
        const stats = g.items.map((s) => (
          <SeriesStatsPanel
            key={s.id}
            lang={lang}
            metric={s.id}
            points={s.points}
            title={metricLabel(lang, s.id)}
          />
        ));
        if (g.items.length === 1)
          return (
            <div key={g.key} className="space-y-3">
              {stats}
              <TimeSeriesChart
                lang={lang}
                title={metricLabel(lang, first.id)}
                data={first.points}
                chartType={chart}
                color={metricSemanticColor(first.id, theme)}
                onChartTypeChange={onChartTypeChange}
              />
            </div>
          );
        const colors = seriesColors(
          g.items.map((s) => s.id),
          theme,
        );
        const series: ChartSeries[] = g.items.map((s, i) => ({
          id: s.id,
          label: metricLabel(lang, s.id),
          color: colors[i]!,
          rows: s.points.map((p, index) => ({ index, a: p, b: null })),
          unit: unitLabel(lang, unitOf(s.id)),
          noData: unavailable.includes(s.id),
        }));
        return (
          <div key={g.key} className="space-y-3">
            <ComparisonChart
              lang={lang}
              title={panelTitle(lang, g.panel)}
              axisLabel={axisName(lang, g.panel, unitOf(first.id))}
              series={series}
              chartType={chart}
              mode="single"
              onChartTypeChange={onChartTypeChange}
            />
            {stats}
          </div>
        );
      })}
    </div>
  );
}
